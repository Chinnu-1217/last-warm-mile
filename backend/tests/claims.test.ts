import { afterEach, describe, expect, it } from 'vitest';
import { extractWithRules } from '../src/domain/ruleExtractor.js';
import { makeClaimRequestHandler } from '../src/handlers/claimRequest.js';
import { makeCreateReportHandler } from '../src/handlers/createReport.js';
import { makeDeliverRequestHandler } from '../src/handlers/deliverRequest.js';
import { makeListRequestsHandler } from '../src/handlers/listRequests.js';
import { getCaller, parseGroups } from '../src/lib/auth.js';
import type { HttpEvent } from '../src/lib/http.js';
import { MemoryRequestRepository } from '../src/repositories/memoryRequestRepository.js';
import type { ServiceDeps } from '../src/services/requestService.js';

const VOL1 = { sub: 'vol-1', groups: '[volunteers]' };
const VOL2 = { sub: 'vol-2', groups: '[volunteers]' };
const UNVERIFIED = { sub: 'new-1', groups: '' };

function ev(opts: { id?: string; user?: { sub: string; groups: string }; body?: unknown; query?: Record<string, string>; headers?: Record<string, string> } = {}): HttpEvent {
  return {
    headers: opts.headers ?? {},
    pathParameters: opts.id ? { id: opts.id } : undefined,
    queryStringParameters: opts.query,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    requestContext: opts.user ? { authorizer: { jwt: { claims: { sub: opts.user.sub, 'cognito:groups': opts.user.groups } } } } : {},
  } as unknown as HttpEvent;
}

async function setup() {
  const repo = new MemoryRequestRepository();
  let n = 0;
  const deps: ServiceDeps = {
    repo,
    extract: async (t) => extractWithRules(t),
    temperature: async () => 4,
    now: () => new Date('2026-12-18T20:00:00Z'),
    newId: () => `req-${++n}`,
  };
  const create = makeCreateReportHandler(() => deps);
  await create(ev({ body: { text: '2 log Dashashwamedh ghat ke paas, kambal nahi hai', lat: 25.3065, lon: 83.0104 } }));
  return {
    repo,
    claim: makeClaimRequestHandler(() => deps),
    deliver: makeDeliverRequestHandler(() => deps),
    list: makeListRequestsHandler(() => deps),
  };
}
const body = (r: { body?: string }) => JSON.parse(r.body!);

describe('POST /requests/{id}/claim', () => {
  it('lets a verified volunteer claim an OPEN request and records the claim', async () => {
    const s = await setup();
    const res = await s.claim(ev({ id: 'req-1', user: VOL1 }));
    expect(res.statusCode).toBe(200);
    expect(body(res).request).toMatchObject({ status: 'CLAIMED', claimed_by: 'vol-1', claimed_at: '2026-12-18T20:00:00.000Z' });
    expect(s.repo.claims.get('req-1')).toMatchObject({ volunteer_id: 'vol-1' });
  });

  it('blocks a second volunteer with 409', async () => {
    const s = await setup();
    await s.claim(ev({ id: 'req-1', user: VOL1 }));
    const res = await s.claim(ev({ id: 'req-1', user: VOL2 }));
    expect(res.statusCode).toBe(409);
    expect((await s.repo.get('req-1'))?.claimed_by).toBe('vol-1');
  });

  it('lets exactly one of 10 concurrent claims win', async () => {
    const s = await setup();
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => s.claim(ev({ id: 'req-1', user: { sub: `vol-${i}`, groups: '[volunteers]' } }))));
    expect(results.filter((r) => r.statusCode === 200)).toHaveLength(1);
    expect(results.filter((r) => r.statusCode === 409)).toHaveLength(9);
  });

  it.each([
    ['anonymous', undefined, 'req-1', 401],
    ['unverified', UNVERIFIED, 'req-1', 403],
    ['unknown id', VOL1, 'nope', 404],
    ['bad id', VOL1, 'a/b', 400],
  ] as const)('rejects %s', async (_n, user, id, status) => {
    const s = await setup();
    expect((await s.claim(ev({ id, user }))).statusCode).toBe(status);
  });
});

describe('POST /requests/{id}/deliver', () => {
  it('lets the claimer mark it delivered with a note', async () => {
    const s = await setup();
    await s.claim(ev({ id: 'req-1', user: VOL1 }));
    const res = await s.deliver(ev({ id: 'req-1', user: VOL1, body: { note: '2 blankets given' } }));
    expect(res.statusCode).toBe(200);
    expect(body(res).request).toMatchObject({ status: 'DELIVERED', delivery_note: '2 blankets given' });
    expect(s.repo.claims.get('req-1')).toMatchObject({ delivered_at: '2026-12-18T20:00:00.000Z', note: '2 blankets given' });
  });

  it('works without a body', async () => {
    const s = await setup();
    await s.claim(ev({ id: 'req-1', user: VOL1 }));
    expect((await s.deliver(ev({ id: 'req-1', user: VOL1 }))).statusCode).toBe(200);
  });

  it('rejects other volunteers (403), unclaimed (409), repeat (409), unknown (404), anonymous (401), long notes (400)', async () => {
    const s = await setup();
    expect((await s.deliver(ev({ id: 'req-1', user: VOL1 }))).statusCode).toBe(409);
    await s.claim(ev({ id: 'req-1', user: VOL1 }));
    expect((await s.deliver(ev({ id: 'req-1', user: VOL2 }))).statusCode).toBe(403);
    expect((await s.deliver(ev({ id: 'req-1' }))).statusCode).toBe(401);
    expect((await s.deliver(ev({ id: 'req-1', user: VOL1, body: { note: 'x'.repeat(301) } }))).statusCode).toBe(400);
    expect((await s.deliver(ev({ id: 'missing', user: VOL1 }))).statusCode).toBe(404);
    expect((await s.deliver(ev({ id: 'req-1', user: VOL1 }))).statusCode).toBe(200);
    expect((await s.deliver(ev({ id: 'req-1', user: VOL1 }))).statusCode).toBe(409);
  });
});

describe('GET /requests (claims views)', () => {
  it('drops claimed requests from the OPEN list and lists "mine" with exact locations', async () => {
    const s = await setup();
    await s.claim(ev({ id: 'req-1', user: VOL1 }));
    expect(body(await s.list(ev({}))).requests).toHaveLength(0);
    const mine = body(await s.list(ev({ user: VOL1, query: { status: 'CLAIMED', mine: '1' } }))).requests;
    expect(mine.map((r: { id: string }) => r.id)).toEqual(['req-1']);
    expect(mine[0]).toMatchObject({ lat: 25.3065, location_precision: 'exact' });
    expect(body(await s.list(ev({ user: VOL2, query: { status: 'CLAIMED', mine: '1' } }))).requests).toHaveLength(0);
    expect((await s.list(ev({ query: { status: 'CLAIMED', mine: '1' } }))).statusCode).toBe(401);
  });
});

describe('auth helpers', () => {
  afterEach(() => {
    delete process.env.LWM_DEV_AUTH;
    delete process.env.AWS_LAMBDA_FUNCTION_NAME;
  });
  it('parses Cognito group claim formats', () => {
    expect(parseGroups('[volunteers coordinators]')).toEqual(['volunteers', 'coordinators']);
    expect(parseGroups(['volunteers'])).toEqual(['volunteers']);
    expect(parseGroups(undefined)).toEqual([]);
  });
  it('accepts the dev header only when LWM_DEV_AUTH=true and never inside Lambda', () => {
    const e = ev({ headers: { 'x-dev-user': 'vol-9,volunteers' } });
    expect(getCaller(e)).toBeNull();
    process.env.LWM_DEV_AUTH = 'true';
    expect(getCaller(e)).toEqual({ sub: 'vol-9', groups: ['volunteers'] });
    process.env.AWS_LAMBDA_FUNCTION_NAME = 'fn';
    expect(getCaller(e)).toBeNull();
  });
});
