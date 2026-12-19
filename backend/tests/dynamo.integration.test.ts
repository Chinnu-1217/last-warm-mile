/**
 * Integration test for the REAL DynamoDB repository. Runs only when DYNAMODB_ENDPOINT is set
 * (DynamoDB Local). See HANDOFF.md "Run DynamoDB Local". Skipped otherwise.
 */
import { CreateTableCommand, DeleteTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AssistanceRequest } from '../src/domain/types.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../src/domain/errors.js';
import { DynamoRequestRepository, STATUS_INDEX, createDocumentClient } from '../src/repositories/dynamoRequestRepository.js';
import { DynamoDailyBudget } from '../src/services/bedrockBudget.js';
import { DynamoStockRepository, StockConflictError } from '../src/repositories/stockRepository.js';

const endpoint = process.env.DYNAMODB_ENDPOINT;
const table = `lwm-requests-test-${Date.now()}`;
const claimsTable = `lwm-claims-test-${Date.now()}`;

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
    await raw.send(new CreateTableCommand({
      TableName: claimsTable, BillingMode: 'PAY_PER_REQUEST',
      AttributeDefinitions: [{ AttributeName: 'request_id', AttributeType: 'S' }],
      KeySchema: [{ AttributeName: 'request_id', KeyType: 'HASH' }],
    }));
    repo = new DynamoRequestRepository(createDocumentClient(endpoint), table, claimsTable);
  });
  afterAll(async () => {
    await raw.send(new DeleteTableCommand({ TableName: table }));
    await raw.send(new DeleteTableCommand({ TableName: claimsTable }));
  });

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

  it('claim: OPEN → CLAIMED, then conflict / not found', async () => {
    await repo.create(req('k1', 'OPEN', '2026-12-18T13:00:00Z'));
    const claimed = await repo.claim('k1', 'vol-1', '2026-12-18T14:00:00Z');
    expect(claimed).toMatchObject({ status: 'CLAIMED', claimed_by: 'vol-1', claimed_at: '2026-12-18T14:00:00Z' });
    await expect(repo.claim('k1', 'vol-2', '2026-12-18T14:01:00Z')).rejects.toBeInstanceOf(ConflictError);
    await expect(repo.claim('nope', 'vol-2', '2026-12-18T14:01:00Z')).rejects.toBeInstanceOf(NotFoundError);
    expect((await repo.get('k1'))?.claimed_by).toBe('vol-1');
  });

  it('claim: exactly one of 10 concurrent claims wins (conditional transaction)', async () => {
    await repo.create(req('race', 'OPEN', '2026-12-18T15:00:00Z'));
    const results = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => repo.claim('race', `vol-${i}`, '2026-12-18T15:01:00Z')));
    const won = results.filter((r) => r.status === 'fulfilled');
    const lost = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(9);
    for (const l of lost) expect(l.reason).toBeInstanceOf(ConflictError);
    const winner = (won[0] as PromiseFulfilledResult<AssistanceRequest>).value.claimed_by;
    expect((await repo.get('race'))?.claimed_by).toBe(winner);
  });

  it('deliver: only the claimer, only once', async () => {
    await repo.create(req('d1', 'OPEN', '2026-12-18T16:00:00Z'));
    await expect(repo.deliver('d1', 'vol-1', '2026-12-18T16:05:00Z')).rejects.toBeInstanceOf(ConflictError);
    await repo.claim('d1', 'vol-1', '2026-12-18T16:01:00Z');
    await expect(repo.deliver('d1', 'vol-2', '2026-12-18T16:05:00Z')).rejects.toBeInstanceOf(ForbiddenError);
    const done = await repo.deliver('d1', 'vol-1', '2026-12-18T16:30:00Z', '2 kambal diye');
    expect(done).toMatchObject({ status: 'DELIVERED', delivered_at: '2026-12-18T16:30:00Z', delivery_note: '2 kambal diye' });
    await expect(repo.deliver('d1', 'vol-1', '2026-12-18T16:31:00Z')).rejects.toBeInstanceOf(ConflictError);
    await expect(repo.deliver('missing', 'vol-1', '2026-12-18T16:31:00Z')).rejects.toBeInstanceOf(NotFoundError);
    expect((await repo.listByStatus('DELIVERED', 10)).map((r) => r.id)).toContain('d1');
  });
  it('release: claimer or coordinator only, deletes the claim so it can be claimed again', async () => {
    await repo.create(req('r1', 'OPEN', '2026-12-18T13:00:00Z'));
    await repo.claim('r1', 'vol-1', '2026-12-18T13:01:00Z');
    await expect(repo.release('r1', 'vol-2', false, 't')).rejects.toBeInstanceOf(ForbiddenError);
    const released = await repo.release('r1', 'vol-1', false, '2026-12-18T13:02:00Z');
    expect(released).toMatchObject({ status: 'OPEN', released_by: 'vol-1' });
    expect(released.claimed_by).toBeUndefined();
    await expect(repo.release('r1', 'vol-1', false, 't')).rejects.toBeInstanceOf(ConflictError);
    await repo.claim('r1', 'vol-2', '2026-12-18T13:03:00Z'); // the claim row was deleted
    expect((await repo.release('r1', 'coord-1', true, '2026-12-18T13:04:00Z')).status).toBe('OPEN');
    await expect(repo.release('ghost', 'coord-1', true, 't')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('close: OPEN only, records who and why', async () => {
    await repo.create(req('c1', 'OPEN', '2026-12-18T14:00:00Z'));
    const closed = await repo.close('c1', 'coord-1', 'test', 'smoke', '2026-12-18T14:01:00Z');
    expect(closed).toMatchObject({ status: 'CLOSED', closed_by: 'coord-1', closed_reason: 'test', closed_note: 'smoke' });
    expect((await repo.listByStatus('CLOSED', 10)).map((r) => r.id)).toContain('c1');
    await expect(repo.close('c1', 'coord-1', 'test', undefined, 't')).rejects.toBeInstanceOf(ConflictError);
    await expect(repo.close('ghost', 'coord-1', 'test', undefined, 't')).rejects.toBeInstanceOf(NotFoundError);
  });
  it('merge: only while OPEN and unchanged since read (optimistic), else null', async () => {
    await repo.create(req('m1', 'OPEN', '2026-12-18T15:00:00Z'));
    const patch = { reports_count: 2, people: 3, source_texts: ['t', 'u'], urgency_words: ['thand'], at: '2026-12-18T15:10:00Z' };
    const merged = await repo.merge('m1', '2026-12-18T15:00:00Z', patch);
    expect(merged).toMatchObject({ reports_count: 2, people: 3, last_report_at: '2026-12-18T15:10:00Z' });
    expect(await repo.merge('m1', '2026-12-18T15:00:00Z', { ...patch, reports_count: 3 })).toBeNull(); // stale
    const both = await Promise.all([1, 2].map(() => repo.merge('m1', '2026-12-18T15:10:00Z', { ...patch, reports_count: 3, at: '2026-12-18T15:20:00Z' })));
    expect(both.filter(Boolean)).toHaveLength(1); // same updated_at read by two writers: one wins
    await repo.claim('m1', 'vol-1', '2026-12-18T15:30:00Z');
    expect(await repo.merge('m1', (await repo.get('m1'))!.updated_at, patch)).toBeNull(); // not OPEN
    expect(await repo.merge('ghost', 'x', patch)).toBeNull();
  });
  it('markAlerted: once, only in the given status; clearAlerted undoes only its own mark', async () => {
    await repo.create(req('al1', 'OPEN', '2026-12-18T16:00:00Z'));
    const both = await Promise.all([1, 2].map(() => repo.markAlerted('al1', 'escalated_at', 'OPEN', 'T1')));
    expect(both.filter(Boolean)).toHaveLength(1);
    expect(await repo.markAlerted('al1', 'escalated_at', 'OPEN', 'T2')).toBe(false);
    await repo.clearAlerted('al1', 'escalated_at', 'T2'); // not ours: no-op
    expect((await repo.get('al1'))!.escalated_at).toBe('T1');
    await repo.clearAlerted('al1', 'escalated_at', 'T1');
    expect((await repo.get('al1'))!.escalated_at).toBeUndefined();
    expect(await repo.markAlerted('al1', 'stale_claim_alerted_at', 'CLAIMED', 'T3')).toBe(false); // wrong status
    expect(await repo.markAlerted('ghost', 'escalated_at', 'OPEN', 'T3')).toBe(false);
  });
  it('deleteSimulated: only is_simulated rows (with their claim), never real ones', async () => {
    await repo.create({ ...req('sim1', 'OPEN', '2026-12-18T17:00:00Z'), is_simulated: true });
    await repo.create(req('real1', 'OPEN', '2026-12-18T17:00:00Z'));
    await repo.claim('sim1', 'v', 't');
    expect(await repo.deleteSimulated('real1')).toBe(false);
    expect(await repo.get('real1')).not.toBeNull();
    expect(await repo.deleteSimulated('sim1')).toBe(true);
    expect(await repo.get('sim1')).toBeNull();
    await repo.create({ ...req('sim1', 'OPEN', '2026-12-18T17:05:00Z'), is_simulated: true });
    await repo.claim('sim1', 'v2', 't2'); // claim row was deleted with it
  });
});

describe.skipIf(!endpoint)('DynamoDailyBudget (DynamoDB Local)', () => {
  const raw = new DynamoDBClient({ endpoint, region: 'ap-south-1', credentials: { accessKeyId: 'local', secretAccessKey: 'local' } });
  const usageTable = `lwm-usage-test-${Date.now()}`;
  beforeAll(async () => {
    await raw.send(new CreateTableCommand({
      TableName: usageTable, BillingMode: 'PAY_PER_REQUEST',
      AttributeDefinitions: [{ AttributeName: 'pk', AttributeType: 'S' }],
      KeySchema: [{ AttributeName: 'pk', KeyType: 'HASH' }],
    }));
  });
  afterAll(async () => {
    await raw.send(new DeleteTableCommand({ TableName: usageTable }));
  });

  it('allows exactly `limit` of 10 concurrent calls per UTC day, then resets', async () => {
    let now = new Date('2026-12-18T10:00:00Z');
    const budget = new DynamoDailyBudget(createDocumentClient(endpoint), usageTable, 3, () => now);
    const results = await Promise.all(Array.from({ length: 10 }, () => budget.tryConsume()));
    expect(results.filter(Boolean)).toHaveLength(3);
    expect(await budget.tryConsume()).toBe(false);
    now = new Date('2026-12-19T00:00:01Z');
    expect(await budget.tryConsume()).toBe(true);
  });

  it('limit 0 (or an invalid limit) never allows a call', async () => {
    for (const limit of [0, Number('abc')]) {
      expect(await new DynamoDailyBudget(createDocumentClient(endpoint), usageTable, limit).tryConsume()).toBe(false);
    }
  });

  it('fails closed (no model call) when the table is missing', async () => {
    const budget = new DynamoDailyBudget(createDocumentClient(endpoint), 'no-such-table', 3);
    expect(await budget.tryConsume()).toBe(false);
  });
});

describe.skipIf(!endpoint)('DynamoStockRepository (DynamoDB Local)', () => {
  const raw = new DynamoDBClient({ endpoint, region: 'ap-south-1', credentials: { accessKeyId: 'local', secretAccessKey: 'local' } });
  const stockTable = `lwm-stock-test-${Date.now()}`;
  let stock: DynamoStockRepository;
  beforeAll(async () => {
    await raw.send(new CreateTableCommand({
      TableName: stockTable, BillingMode: 'PAY_PER_REQUEST',
      AttributeDefinitions: [{ AttributeName: 'collection_point', AttributeType: 'S' }, { AttributeName: 'item', AttributeType: 'S' }],
      KeySchema: [{ AttributeName: 'collection_point', KeyType: 'HASH' }, { AttributeName: 'item', KeyType: 'RANGE' }],
    }));
    stock = new DynamoStockRepository(createDocumentClient(endpoint), stockTable);
  });
  afterAll(async () => { await raw.send(new DeleteTableCommand({ TableName: stockTable })); });

  it('set: create once, then only with the current version', async () => {
    expect((await stock.set('P1', 'blanket', 10, 0, 'c', 't1')).version).toBe(1);
    await expect(stock.set('P1', 'blanket', 5, 0, 'c', 't2')).rejects.toBeInstanceOf(StockConflictError);
    expect((await stock.set('P1', 'blanket', 12, 1, 'c', 't3')).quantity).toBe(12);
    await expect(stock.set('P1', 'blanket', 1, 1, 'c', 't4')).rejects.toBeInstanceOf(StockConflictError);
    expect((await stock.list()).length).toBe(1);
  });

  it('adjust: 20 concurrent takes of 1 from 12 → exactly 12 succeed, quantity ends at 0', async () => {
    const results = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => stock.adjust('P1', 'blanket', -1, `v${i}`, 't')));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(12);
    expect((await stock.get('P1', 'blanket'))!.quantity).toBe(0);
    await expect(stock.adjust('P1', 'blanket', -1, 'v', 't')).rejects.toBeInstanceOf(StockConflictError);
    expect((await stock.adjust('P1', 'blanket', 5, 'c', 't')).quantity).toBe(5);
    await expect(stock.adjust('Ghost', 'blanket', 5, 'c', 't')).rejects.toBeInstanceOf(StockConflictError);
  });
});
