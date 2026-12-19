import { describe, expect, it } from 'vitest';
import { extractWithRules } from '../src/domain/ruleExtractor.js';
import { makeCreateReportHandler } from '../src/handlers/createReport.js';
import { makeListRequestsHandler } from '../src/handlers/listRequests.js';
import type { HttpEvent } from '../src/lib/http.js';
import { MemoryRequestRepository } from '../src/repositories/memoryRequestRepository.js';
import type { ServiceDeps } from '../src/services/requestService.js';
import { createOpenMeteoLookup } from '../src/services/weather.js';

function event(partial: Partial<HttpEvent>): HttpEvent {
  return { requestContext: {}, headers: {}, ...partial } as unknown as HttpEvent;
}

function setup(opts: { temp?: number | null; now?: Date; geocode?: ServiceDeps['geocode'] } = {}) {
  const repo = new MemoryRequestRepository();
  let clock = opts.now ?? new Date('2026-12-18T20:00:00Z');
  let n = 0;
  const deps: ServiceDeps = {
    repo,
    extract: async (t) => extractWithRules(t),
    temperature: async () => (opts.temp === undefined ? 4 : opts.temp),
    geocode: opts.geocode,
    now: () => clock,
    newId: () => `req-${++n}`,
  };
  return {
    repo,
    create: makeCreateReportHandler(() => deps),
    list: makeListRequestsHandler(() => deps),
    advance: (hours: number) => (clock = new Date(clock.getTime() + hours * 3_600_000)),
  };
}

const post = (body: unknown) => event({ body: JSON.stringify(body) });

describe('POST /reports', () => {
  it('creates a scored OPEN request from a typed report', async () => {
    const { create, repo } = setup();
    const res = await create(post({ text: '2 log station gate ke paas, kambal nahi hai', lat: 28.6427, lon: 77.2195 }));
    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.body!);
    expect(body.request).toMatchObject({ people: 2, need: 'blanket', place_text: 'station gate', score: 30, status: 'OPEN', temp_c: 4 });
    expect(body.request.reason).toBe('4°C now, 2 people, waiting 0 min');
    expect((await repo.get('req-1'))?.source_texts).toEqual(['2 log station gate ke paas, kambal nahi hai']);
  });

  it('lets the reporter override the people count', async () => {
    const { create } = setup();
    const res = await create(post({ text: 'some people near the bridge', lat: 28.6, lon: 77.2, people: 5 }));
    expect(JSON.parse(res.body!).request.people).toBe(5);
  });

  it('still creates the request when weather is unavailable', async () => {
    const { create } = setup({ temp: null });
    const res = await create(post({ text: '2 log station gate ke paas', lat: 28.6, lon: 77.2 }));
    expect(res.statusCode).toBe(201);
    expect(JSON.parse(res.body!).request.reason).toMatch(/^temperature unknown/);
  });

  it.each([
    [undefined, 400, 'Request body is required'],
    ['not json', 400, 'Request body must be valid JSON'],
    [JSON.stringify({ text: 'hi', lat: 28.6, lon: 77.2 }), 400, 'Invalid report'],
    [JSON.stringify({ text: 'two people cold', lat: 120, lon: 77.2 }), 400, 'Invalid report'],
    [JSON.stringify({ text: 'two people cold', lat: 28.6 }), 400, 'Invalid report'],
  ])('rejects bad input %#', async (body, status, error) => {
    const { create } = setup();
    const res = await create(event({ body }));
    expect(res.statusCode).toBe(status);
    expect(JSON.parse(res.body!).error).toBe(error);
  });

  it('records device coordinates as location_source=device', async () => {
    const { create, repo } = setup();
    await create(post({ text: '2 log station gate ke paas', lat: 28.6, lon: 77.2 }));
    expect((await repo.get('req-1'))?.location_source).toBe('device');
  });

  it('geocodes the extracted place when no coordinates are given', async () => {
    const geocode = async (place: string) => (place === 'station gate' ? { lat: 28.6427, lon: 77.2195, display_name: 'x' } : null);
    const { create, repo } = setup({ geocode });
    const res = await create(post({ text: '2 log station gate ke paas, kambal nahi hai' }));
    expect(res.statusCode).toBe(201);
    expect(JSON.parse(res.body!).request.location_source).toBe('geocoded');
    expect(await repo.get('req-1')).toMatchObject({ lat: 28.6427, lon: 77.2195, location_source: 'geocoded' });
  });

  it.each([
    ['place not found', async () => null, '2 log station gate ke paas'],
    ['no place mentioned', async () => ({ lat: 1, lon: 1, display_name: '' }), 'two people very cold tonight'],
    ['geocoding not configured', undefined, '2 log station gate ke paas'],
  ] as Array<[string, ServiceDeps['geocode'], string]>)('returns 422 without coordinates when %s', async (_n, geocode, text) => {
    const { create, repo } = setup({ geocode });
    const res = await create(post({ text }));
    expect(res.statusCode).toBe(422);
    expect(JSON.parse(res.body!).error).toMatch(/Could not find this place/);
    expect(await repo.listByStatus('OPEN', 10)).toEqual([]);
  });

  it('returns 500 without leaking internals when storage fails', async () => {
    const deps: ServiceDeps = {
      repo: { create: async () => { throw new Error('secret db detail'); }, get: async () => null, listByStatus: async () => [], claim: async () => { throw new Error('x'); }, deliver: async () => { throw new Error('x'); }, release: async () => { throw new Error('x'); }, close: async () => { throw new Error('x'); }, merge: async () => null, markAlerted: async () => false, clearAlerted: async () => {}, deleteSimulated: async () => false },
      extract: async (t) => extractWithRules(t),
      temperature: async () => 4,
    };
    const res = await makeCreateReportHandler(() => deps)(post({ text: '2 log gate ke paas', lat: 1, lon: 1 }));
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain('secret');
  });
});

describe('GET /requests', () => {
  it('ranks by recomputed score, including waiting time', async () => {
    const s = setup();
    await s.create(post({ text: 'ek aadmi bus stand ke paas', lat: 28.61, lon: 77.21 })); // 1 person, older
    s.advance(3);
    await s.create(post({ text: '3 log flyover ke neeche', lat: 28.62, lon: 77.22 })); // 3 people, new
    const res = await s.list(event({ queryStringParameters: { lat: '28.6', lon: '77.2' } }));
    expect(res.statusCode).toBe(200);
    const { requests } = JSON.parse(res.body!);
    // req-1: 24 + 3 + 15 (3 h) = 42 ; req-2: 24 + 9 + 0 = 33
    expect(requests.map((r: { id: string }) => r.id)).toEqual(['req-1', 'req-2']);
    expect(requests[0].score).toBe(42);
    expect(requests[0].reason).toContain('waiting 3 h');
    expect(requests[0].distance_km).toBeGreaterThan(0);
  });

  it('coarsens locations and hides report text for anonymous callers', async () => {
    const s = setup();
    await s.create(post({ text: '2 log station gate ke paas', lat: 28.64271, lon: 77.21956 }));
    const anon = JSON.parse((await s.list(event({}))).body!).requests[0];
    expect(anon).toMatchObject({ lat: 28.64, lon: 77.22, location_precision: 'approximate', source_texts: [], distance_km: null });
    const withClaims = (claims: Record<string, string>) => event({ requestContext: { authorizer: { jwt: { claims } } } } as unknown as Partial<HttpEvent>);
    // Signed in but NOT verified (self sign-up, no group): still approximate, no report text.
    const unverified = JSON.parse((await s.list(withClaims({ sub: 'new-1' }))).body!).requests[0];
    expect(unverified).toMatchObject({ lat: 28.64, location_precision: 'approximate', source_texts: [] });
    // Verified volunteer (HTTP API passes cognito:groups as "[volunteers]"): exact.
    const authed = await s.list(withClaims({ sub: 'vol-1', 'cognito:groups': '[volunteers]' }));
    expect(JSON.parse(authed.body!).requests[0]).toMatchObject({ lat: 28.64271, location_precision: 'exact' });
    const coord = await s.list(withClaims({ sub: 'c-1', 'cognito:groups': '[coordinators]' }));
    expect(JSON.parse(coord.body!).requests[0]).toMatchObject({ location_precision: 'exact' });
  });

  it('validates query parameters', async () => {
    const s = setup();
    expect((await s.list(event({ queryStringParameters: { status: 'NOPE' } }))).statusCode).toBe(400);
    expect((await s.list(event({ queryStringParameters: { lat: '28.6' } }))).statusCode).toBe(400);
  });
});

describe('Open-Meteo lookup', () => {
  it('parses current temperature', async () => {
    const fetchImpl = (async () => new Response(JSON.stringify({ current: { temperature_2m: 6.3 } }))) as typeof fetch;
    expect(await createOpenMeteoLookup({ fetchImpl })(28.6, 77.2)).toBe(6.3);
  });
  it('returns null on HTTP error, bad payload or network failure', async () => {
    const bad = (async () => new Response('x', { status: 503 })) as typeof fetch;
    const weird = (async () => new Response(JSON.stringify({ current: {} }))) as typeof fetch;
    const boom = (async () => { throw new Error('offline'); }) as typeof fetch;
    for (const fetchImpl of [bad, weird, boom]) expect(await createOpenMeteoLookup({ fetchImpl })(1, 1)).toBeNull();
  });
});
