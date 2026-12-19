import { describe, expect, it } from 'vitest';
import { extractWithRules } from '../src/domain/ruleExtractor.js';
import { makeClaimRequestHandler } from '../src/handlers/claimRequest.js';
import { makeCoordinatorVolunteersHandler } from '../src/handlers/coordinatorVolunteers.js';
import { makeCreateReportHandler } from '../src/handlers/createReport.js';
import { makeListRequestsHandler } from '../src/handlers/listRequests.js';
import { makeManageRequestHandler } from '../src/handlers/manageRequest.js';
import type { HttpEvent } from '../src/lib/http.js';
import { MemoryRequestRepository } from '../src/repositories/memoryRequestRepository.js';
import { MemoryUserDirectory, SUB_PATTERN } from '../src/repositories/userDirectory.js';
import { MemoryVolunteerRepository } from '../src/repositories/volunteerRepository.js';
import type { ServiceDeps } from '../src/services/requestService.js';

const VOL1 = { sub: 'vol-1', groups: '[volunteers]' };
const VOL2 = { sub: 'vol-2', groups: '[volunteers]' };
const COORD = { sub: 'coord-1', groups: '[coordinators]' };
const NOBODY = { sub: 'new-1', groups: '' };

function ev(path: string, opts: { method?: string; id?: string; sub?: string; user?: { sub: string; groups: string }; body?: unknown } = {}): HttpEvent {
  return {
    rawPath: path,
    headers: {},
    pathParameters: opts.id ? { id: opts.id } : opts.sub ? { sub: opts.sub } : undefined,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    requestContext: {
      http: { method: opts.method ?? 'POST' },
      ...(opts.user ? { authorizer: { jwt: { claims: { sub: opts.user.sub, 'cognito:groups': opts.user.groups } } } } : {}),
    },
  } as unknown as HttpEvent;
}

async function setup() {
  const repo = new MemoryRequestRepository();
  let n = 0;
  const deps: ServiceDeps = { repo, extract: async (t) => extractWithRules(t), temperature: async () => 4, now: () => new Date('2026-12-18T20:00:00Z'), newId: () => `req-${++n}` };
  await makeCreateReportHandler(() => deps)({ headers: {}, body: JSON.stringify({ text: '2 log ghat ke paas, kambal nahi hai', lat: 25.3, lon: 83.0 }), requestContext: {} } as unknown as HttpEvent);
  return { repo, claim: makeClaimRequestHandler(() => deps), manage: makeManageRequestHandler(() => deps), list: makeListRequestsHandler(() => deps) };
}

describe('release', () => {
  it('lets the claimer give a request back, and someone else claim it again', async () => {
    const { repo, claim, manage } = await setup();
    expect((await claim(ev('/requests/req-1/claim', { id: 'req-1', user: VOL1 }))).statusCode).toBe(200);
    const res = await manage(ev('/requests/req-1/release', { id: 'req-1', user: VOL1 }));
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body!);
    expect(body.request.status).toBe('OPEN');
    expect(body.request.claimed_by).toBeUndefined();
    expect(body.request.released_by).toBe('vol-1');
    expect(repo.claims.has('req-1')).toBe(false);
    expect((await claim(ev('/requests/req-1/claim', { id: 'req-1', user: VOL2 }))).statusCode).toBe(200);
  });

  it("refuses another volunteer's claim (403) but lets a coordinator free it", async () => {
    const { claim, manage } = await setup();
    await claim(ev('/requests/req-1/claim', { id: 'req-1', user: VOL1 }));
    expect((await manage(ev('/requests/req-1/release', { id: 'req-1', user: VOL2 }))).statusCode).toBe(403);
    expect((await manage(ev('/requests/req-1/release', { id: 'req-1', user: COORD }))).statusCode).toBe(200);
  });

  it('401 anonymous, 404 unknown, 409 when not CLAIMED', async () => {
    const { manage } = await setup();
    expect((await manage(ev('/requests/req-1/release', { id: 'req-1' }))).statusCode).toBe(401);
    expect((await manage(ev('/requests/nope/release', { id: 'nope', user: COORD }))).statusCode).toBe(404);
    expect((await manage(ev('/requests/req-1/release', { id: 'req-1', user: COORD }))).statusCode).toBe(409);
  });
});

describe('close', () => {
  it('coordinators close OPEN requests; they leave the OPEN list', async () => {
    const { manage, list } = await setup();
    const res = await manage(ev('/requests/req-1/close', { id: 'req-1', user: COORD, body: { reason: 'test', note: 'smoke test' } }));
    expect(res.statusCode).toBe(200);
    const r = JSON.parse(res.body!).request;
    expect(r).toMatchObject({ status: 'CLOSED', closed_by: 'coord-1', closed_reason: 'test', closed_note: 'smoke test' });
    const open = JSON.parse((await list({ headers: {}, requestContext: {} } as unknown as HttpEvent)).body!);
    expect(open.requests).toEqual([]);
    const closed = JSON.parse((await list({ headers: {}, queryStringParameters: { status: 'CLOSED' }, requestContext: {} } as unknown as HttpEvent)).body!);
    expect(closed.requests[0].closed_by).toBeUndefined(); // anonymous view hides who closed it
    expect(closed.requests[0].closed_note).toBeUndefined();
  });

  it('refuses volunteers (403), bad reasons (400) and non-OPEN requests (409)', async () => {
    const { claim, manage } = await setup();
    expect((await manage(ev('/requests/req-1/close', { id: 'req-1', user: VOL1, body: { reason: 'test' } }))).statusCode).toBe(403);
    expect((await manage(ev('/requests/req-1/close', { id: 'req-1', user: COORD, body: { reason: 'boring' } }))).statusCode).toBe(400);
    expect((await manage(ev('/requests/req-1/close', { id: 'req-1', user: COORD, body: { reason: 'test', extra: 1 } }))).statusCode).toBe(400);
    expect((await manage(ev('/requests/req-1/close', { id: 'req-1', user: COORD }))).statusCode).toBe(400);
    await claim(ev('/requests/req-1/claim', { id: 'req-1', user: VOL1 }));
    expect((await manage(ev('/requests/req-1/close', { id: 'req-1', user: COORD, body: { reason: 'test' } }))).statusCode).toBe(409);
  });
});

describe('coordinator volunteers', () => {
  function setupDir() {
    const directory = new MemoryUserDirectory([
      { sub: 'new-1', email: 'n@x.test', status: 'CONFIRMED', enabled: true, verified: false, coordinator: false },
      { sub: 'vol-1', email: 'v@x.test', status: 'CONFIRMED', enabled: true, verified: true, coordinator: false },
    ]);
    const volunteers = new MemoryVolunteerRepository();
    const h = makeCoordinatorVolunteersHandler(() => ({ directory, volunteers }));
    return { directory, volunteers, h };
  }

  it('is coordinators only', async () => {
    const { h } = setupDir();
    expect((await h(ev('/coordinator/volunteers', { method: 'GET' }))).statusCode).toBe(401);
    expect((await h(ev('/coordinator/volunteers', { method: 'GET', user: VOL1 }))).statusCode).toBe(403);
    expect((await h(ev('/coordinator/volunteers/new-1/verify', { sub: 'new-1', user: NOBODY }))).statusCode).toBe(403);
  });

  it('lists accounts (unverified first, with profile names) and verifies / unverifies', async () => {
    const { h, volunteers, directory } = setupDir();
    await volunteers.put({ id: 'new-1', name: 'Asha', verified: false, active: true, created_at: 'x', updated_at: 'x' });
    const list = JSON.parse((await h(ev('/coordinator/volunteers', { method: 'GET', user: COORD }))).body!).volunteers;
    expect(list.map((u: { sub: string }) => u.sub)).toEqual(['new-1', 'vol-1']);
    expect(list[0].name).toBe('Asha');
    const res = await h(ev('/coordinator/volunteers/new-1/verify', { sub: 'new-1', user: COORD }));
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body!).volunteer).toMatchObject({ sub: 'new-1', verified: true, name: 'Asha' });
    expect(directory.users.get('new-1')!.verified).toBe(true);
    await h(ev('/coordinator/volunteers/new-1/unverify', { sub: 'new-1', user: COORD }));
    expect(directory.users.get('new-1')!.verified).toBe(false);
  });

  it('404 for unknown users, 400 for malformed ids', async () => {
    const { h } = setupDir();
    expect((await h(ev('/coordinator/volunteers/ghost/verify', { sub: 'ghost', user: COORD }))).statusCode).toBe(404);
    expect((await h(ev('/coordinator/volunteers/a%22b/verify', { sub: 'a"b', user: COORD }))).statusCode).toBe(400);
  });

  it('only real Cognito subs (UUIDs) reach a ListUsers filter', () => {
    expect(SUB_PATTERN.test('3f1c2a4e-1b2c-4d5e-8f90-1234567890ab')).toBe(true);
    expect(SUB_PATTERN.test('x" or sub ^= "')).toBe(false);
  });
});
