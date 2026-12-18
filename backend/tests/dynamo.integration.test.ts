/**
 * Integration test for the REAL DynamoDB repository. Runs only when DYNAMODB_ENDPOINT is set
 * (DynamoDB Local). See HANDOFF.md "Run DynamoDB Local". Skipped otherwise.
 */
import { CreateTableCommand, DeleteTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AssistanceRequest } from '../src/domain/types.js';
import { DynamoRequestRepository, STATUS_INDEX, createDocumentClient } from '../src/repositories/dynamoRequestRepository.js';

const endpoint = process.env.DYNAMODB_ENDPOINT;
const table = `lwm-requests-test-${Date.now()}`;

function req(id: string, status: AssistanceRequest['status'], created_at: string): AssistanceRequest {
  return {
    id, lat: 28.6, lon: 77.2, location_source: 'device', people: 2, need: 'blanket', place_text: 'gate', status, reports_count: 1, score: 30,
    reason: 'r', score_breakdown: { temp_weight: 24, people_weight: 6, wait_weight: 0, confidence_bonus: 0 },
    temp_c: 4, urgency_words: [], source_texts: ['t'], extraction_method: 'rules', is_simulated: false, created_at, updated_at: created_at,
  };
}

describe.skipIf(!endpoint)('DynamoRequestRepository (DynamoDB Local)', () => {
  const raw = new DynamoDBClient({ endpoint, region: 'ap-south-1', credentials: { accessKeyId: 'local', secretAccessKey: 'local' } });
  let repo: DynamoRequestRepository;

  beforeAll(async () => {
    await raw.send(new CreateTableCommand({
      TableName: table, BillingMode: 'PAY_PER_REQUEST',
      AttributeDefinitions: [{ AttributeName: 'id', AttributeType: 'S' }, { AttributeName: 'status', AttributeType: 'S' }, { AttributeName: 'created_at', AttributeType: 'S' }],
      KeySchema: [{ AttributeName: 'id', KeyType: 'HASH' }],
      GlobalSecondaryIndexes: [{ IndexName: STATUS_INDEX, KeySchema: [{ AttributeName: 'status', KeyType: 'HASH' }, { AttributeName: 'created_at', KeyType: 'RANGE' }], Projection: { ProjectionType: 'ALL' } }],
    }));
    repo = new DynamoRequestRepository(createDocumentClient(endpoint), table);
  });
  afterAll(async () => { await raw.send(new DeleteTableCommand({ TableName: table })); });

  it('creates, gets and refuses duplicate ids', async () => {
    await repo.create(req('a', 'OPEN', '2026-12-18T10:00:00Z'));
    expect((await repo.get('a'))?.place_text).toBe('gate');
    await expect(repo.create(req('a', 'OPEN', '2026-12-18T10:00:00Z'))).rejects.toThrow();
    expect(await repo.get('missing')).toBeNull();
  });

  it('lists by status via the GSI, newest first', async () => {
    await repo.create(req('b', 'OPEN', '2026-12-18T11:00:00Z'));
    await repo.create(req('c', 'DELIVERED', '2026-12-18T12:00:00Z'));
    expect((await repo.listByStatus('OPEN', 10)).map((r) => r.id)).toEqual(['b', 'a']);
    expect((await repo.listByStatus('DELIVERED', 10)).map((r) => r.id)).toEqual(['c']);
  });
});
