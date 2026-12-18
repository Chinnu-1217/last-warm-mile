import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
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
  ) {}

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
