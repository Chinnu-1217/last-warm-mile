import { DynamoDBClient, TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { ConflictError, NotFoundError } from '../domain/errors.js';
import { explainDeliverFailure } from './deliverRules.js';
import type { AssistanceRequest, RequestStatus } from '../domain/types.js';
import type { RequestRepository } from './requestRepository.js';

/** GSI name; must match infra/template.yaml. */
export const STATUS_INDEX = 'status-created_at-index';

export function createDocumentClient(endpoint?: string): DynamoDBDocumentClient {
  // An explicit endpoint means DynamoDB Local: use dummy credentials so real AWS keys are never sent to it.
  const client = new DynamoDBClient(
    endpoint
      ? { endpoint, region: process.env.AWS_REGION ?? 'ap-south-1', credentials: { accessKeyId: 'local', secretAccessKey: 'local' } }
      : {},
  );
  return DynamoDBDocumentClient.from(client, {
    marshallOptions: { removeUndefinedValues: true, convertEmptyValues: false },
  });
}

/** Real Amazon DynamoDB implementation (works against AWS or DynamoDB Local via DYNAMODB_ENDPOINT). */
export class DynamoRequestRepository implements RequestRepository {
  constructor(
    private readonly doc: DynamoDBDocumentClient,
    private readonly tableName: string,
    /** Claims table; required for claim()/deliver(). */
    private readonly claimsTable?: string,
  ) {}

  private requireClaimsTable(): string {
    if (!this.claimsTable) throw new Error('CLAIMS_TABLE is not configured');
    return this.claimsTable;
  }

  async claim(id: string, volunteerId: string, at: string): Promise<AssistanceRequest> {
    try {
      // Both writes succeed or neither does. The Requests condition is what makes double claims impossible.
      await this.doc.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.tableName,
                Key: { id },
                UpdateExpression: 'SET #s = :claimed, claimed_by = :v, claimed_at = :at, updated_at = :at',
                ConditionExpression: 'attribute_exists(id) AND #s = :open',
                ExpressionAttributeNames: { '#s': 'status' },
                ExpressionAttributeValues: { ':claimed': 'CLAIMED', ':open': 'OPEN', ':v': volunteerId, ':at': at },
              },
            },
            {
              Put: {
                TableName: this.requireClaimsTable(),
                Item: { request_id: id, volunteer_id: volunteerId, claimed_at: at },
                ConditionExpression: 'attribute_not_exists(request_id)',
              },
            },
          ],
        }),
      );
    } catch (err) {
      if (!(err instanceof TransactionCanceledException)) throw err;
      const current = await this.get(id);
      if (!current) throw new NotFoundError(`Request ${id} not found`);
      throw new ConflictError(`Request ${id} is ${current.status}, not OPEN`);
    }
    return (await this.get(id))!;
  }

  async deliver(id: string, volunteerId: string, at: string, note?: string): Promise<AssistanceRequest> {
    const noteSet = note ? ', delivery_note = :note' : '';
    try {
      await this.doc.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.tableName,
                Key: { id },
                UpdateExpression: `SET #s = :delivered, delivered_at = :at, updated_at = :at${noteSet}`,
                ConditionExpression: 'attribute_exists(id) AND #s = :claimed AND claimed_by = :v',
                ExpressionAttributeNames: { '#s': 'status' },
                ExpressionAttributeValues: { ':delivered': 'DELIVERED', ':claimed': 'CLAIMED', ':v': volunteerId, ':at': at, ...(note ? { ':note': note } : {}) },
              },
            },
            {
              Update: {
                TableName: this.requireClaimsTable(),
                Key: { request_id: id },
                UpdateExpression: `SET delivered_at = :at${note ? ', note = :note' : ''}`,
                ConditionExpression: 'attribute_exists(request_id) AND volunteer_id = :v',
                ExpressionAttributeValues: { ':at': at, ':v': volunteerId, ...(note ? { ':note': note } : {}) },
              },
            },
          ],
        }),
      );
    } catch (err) {
      if (!(err instanceof TransactionCanceledException)) throw err;
      throw explainDeliverFailure(id, volunteerId, await this.get(id));
    }
    return (await this.get(id))!;
  }

  async create(request: AssistanceRequest): Promise<void> {
    await this.doc.send(
      new PutCommand({
        TableName: this.tableName,
        Item: request,
        ConditionExpression: 'attribute_not_exists(id)',
      }),
    );
  }

  async get(id: string): Promise<AssistanceRequest | null> {
    const out = await this.doc.send(new GetCommand({ TableName: this.tableName, Key: { id } }));
    return (out.Item as AssistanceRequest | undefined) ?? null;
  }

  async listByStatus(status: RequestStatus, max: number): Promise<AssistanceRequest[]> {
    const items: AssistanceRequest[] = [];
    let startKey: Record<string, unknown> | undefined;
    do {
      const out = await this.doc.send(
        new QueryCommand({
          TableName: this.tableName,
          IndexName: STATUS_INDEX,
          KeyConditionExpression: '#s = :s',
          ExpressionAttributeNames: { '#s': 'status' },
          ExpressionAttributeValues: { ':s': status },
          ScanIndexForward: false, // newest first
          ExclusiveStartKey: startKey,
        }),
      );
      items.push(...((out.Items ?? []) as AssistanceRequest[]));
      startKey = out.LastEvaluatedKey;
    } while (startKey && items.length < max);
    return items.slice(0, max);
  }
}

