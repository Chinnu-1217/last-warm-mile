import { ConditionalCheckFailedException, DynamoDBClient, TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { ConflictError, NotFoundError } from '../domain/errors.js';
import { explainCloseFailure, explainDeliverFailure, explainReleaseFailure } from './deliverRules.js';
import type { AssistanceRequest, CloseReason, RequestStatus } from '../domain/types.js';
import type { AlertField, MergePatch, RequestRepository } from './requestRepository.js';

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

  async release(id: string, actorId: string, asCoordinator: boolean, at: string): Promise<AssistanceRequest> {
    // A volunteer may only release their own claim; a coordinator may release any claim.
    const own = asCoordinator ? '' : ' AND claimed_by = :v';
    try {
      await this.doc.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.tableName,
                Key: { id },
                UpdateExpression: 'SET #s = :open, updated_at = :at, released_at = :at, released_by = :v REMOVE claimed_by, claimed_at',
                ConditionExpression: `attribute_exists(id) AND #s = :claimed${own}`,
                ExpressionAttributeNames: { '#s': 'status' },
                ExpressionAttributeValues: { ':open': 'OPEN', ':claimed': 'CLAIMED', ':v': actorId, ':at': at },
              },
            },
            // Removing the claim row lets the request be claimed again (claim() requires it to be absent).
            { Delete: { TableName: this.requireClaimsTable(), Key: { request_id: id } } },
          ],
        }),
      );
    } catch (err) {
      if (!(err instanceof TransactionCanceledException)) throw err;
      throw explainReleaseFailure(id, actorId, asCoordinator, await this.get(id));
    }
    return (await this.get(id))!;
  }

  async merge(id: string, expectedUpdatedAt: string, patch: MergePatch): Promise<AssistanceRequest | null> {
    try {
      const out = await this.doc.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: { id },
          UpdateExpression: 'SET reports_count = :n, people = :p, source_texts = :t, urgency_words = :u, updated_at = :at, last_report_at = :at',
          ConditionExpression: 'attribute_exists(id) AND #s = :open AND updated_at = :prev',
          ExpressionAttributeNames: { '#s': 'status' },
          ExpressionAttributeValues: {
            ':n': patch.reports_count, ':p': patch.people, ':t': patch.source_texts, ':u': patch.urgency_words,
            ':at': patch.at, ':open': 'OPEN', ':prev': expectedUpdatedAt,
          },
          ReturnValues: 'ALL_NEW',
        }),
      );
      return out.Attributes as AssistanceRequest;
    } catch (err) {
      if (err instanceof ConditionalCheckFailedException) return null;
      throw err;
    }
  }

  async markAlerted(id: string, field: AlertField, status: 'OPEN' | 'CLAIMED', at: string): Promise<boolean> {
    try {
      await this.doc.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: { id },
          UpdateExpression: 'SET #f = :at',
          ConditionExpression: 'attribute_exists(id) AND #s = :s AND attribute_not_exists(#f)',
          ExpressionAttributeNames: { '#f': field, '#s': 'status' },
          ExpressionAttributeValues: { ':at': at, ':s': status },
        }),
      );
      return true;
    } catch (err) {
      if (err instanceof ConditionalCheckFailedException) return false;
      throw err;
    }
  }

  async clearAlerted(id: string, field: AlertField, at: string): Promise<void> {
    try {
      await this.doc.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: { id },
          UpdateExpression: 'REMOVE #f',
          ConditionExpression: '#f = :at',
          ExpressionAttributeNames: { '#f': field },
          ExpressionAttributeValues: { ':at': at },
        }),
      );
    } catch (err) {
      if (!(err instanceof ConditionalCheckFailedException)) throw err;
    }
  }

  async deleteSimulated(id: string): Promise<boolean> {
    try {
      await this.doc.send(
        new TransactWriteCommand({
          TransactItems: [
            { Delete: { TableName: this.tableName, Key: { id }, ConditionExpression: 'is_simulated = :t', ExpressionAttributeValues: { ':t': true } } },
            { Delete: { TableName: this.requireClaimsTable(), Key: { request_id: id } } },
          ],
        }),
      );
      return true;
    } catch (err) {
      if (err instanceof TransactionCanceledException) return false;
      throw err;
    }
  }

  async close(id: string, actorId: string, reason: CloseReason, note: string | undefined, at: string): Promise<AssistanceRequest> {
    try {
      const out = await this.doc.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: { id },
          UpdateExpression: `SET #s = :closed, closed_by = :v, closed_at = :at, closed_reason = :r, updated_at = :at${note ? ', closed_note = :n' : ''}`,
          ConditionExpression: 'attribute_exists(id) AND #s = :open',
          ExpressionAttributeNames: { '#s': 'status' },
          ExpressionAttributeValues: { ':closed': 'CLOSED', ':open': 'OPEN', ':v': actorId, ':at': at, ':r': reason, ...(note ? { ':n': note } : {}) },
          ReturnValues: 'ALL_NEW',
        }),
      );
      return out.Attributes as AssistanceRequest;
    } catch (err) {
      if (!(err instanceof ConditionalCheckFailedException)) throw err;
      throw explainCloseFailure(id, await this.get(id));
    }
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

