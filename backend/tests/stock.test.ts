import { describe, expect, it } from 'vitest';
import { makeStockHandler } from '../src/handlers/stock.js';
import type { HttpEvent } from '../src/lib/http.js';
import { MemoryStockRepository } from '../src/repositories/stockRepository.js';

const VOL = { sub: 'vol-1', groups: '[volunteers]' };
const COORD = { sub: 'coord-1', groups: '[coordinators]' };
const NEW = { sub: 'new-1', groups: '' };

function ev(method: string, path: string, user?: { sub: string; groups: string }, body?: unknown): HttpEvent {
  return {
    rawPath: path,
    headers: {},
    body: body === undefined ? undefined : JSON.stringify(body),
    requestContext: { http: { method }, ...(user ? { authorizer: { jwt: { claims: { sub: user.sub, 'cognito:groups': user.groups } } } } : {}) },
  } as unknown as HttpEvent;
}

function setup() {
  const stock = new MemoryStockRepository();
  return { stock, h: makeStockHandler(() => ({ stock, now: () => new Date('2026-12-19T10:00:00Z') })) };
}
const point = 'Assi Ghat NGO office';

describe('stock', () => {
  it('401 anonymous, 403 unverified, 200 for volunteers (read)', async () => {
    const { h } = setup();
    expect((await h(ev('GET', '/stock'))).statusCode).toBe(401);
    expect((await h(ev('GET', '/stock', NEW))).statusCode).toBe(403);
    expect((await h(ev('GET', '/stock', VOL))).statusCode).toBe(200);
  });

  it('coordinators create and update with optimistic locking; stale versions get 409 with the current entry', async () => {
    const { h } = setup();
    const c = await h(ev('PUT', '/stock', COORD, { collection_point: point, item: 'blanket', quantity: 40, expected_version: 0 }));
    expect(c.statusCode).toBe(200);
    expect(JSON.parse(c.body!).entry).toMatchObject({ quantity: 40, version: 1, updated_by: 'coord-1' });
    expect((await h(ev('PUT', '/stock', COORD, { collection_point: point, item: 'blanket', quantity: 5, expected_version: 0 }))).statusCode).toBe(409);
    expect((await h(ev('PUT', '/stock', COORD, { collection_point: point, item: 'blanket', quantity: 35, expected_version: 1 }))).statusCode).toBe(200);
    const stale = await h(ev('PUT', '/stock', COORD, { collection_point: point, item: 'blanket', quantity: 99, expected_version: 1 }));
    expect(stale.statusCode).toBe(409);
    expect(JSON.parse(stale.body!).current).toMatchObject({ quantity: 35, version: 2 });
    const list = JSON.parse((await h(ev('GET', '/stock', VOL))).body!).stock;
    expect(list).toHaveLength(1);
  });

  it('volunteers cannot set stock, only take 1–50; never below zero', async () => {
    const { h } = setup();
    await h(ev('PUT', '/stock', COORD, { collection_point: point, item: 'blanket', quantity: 10, expected_version: 0 }));
    expect((await h(ev('PUT', '/stock', VOL, { collection_point: point, item: 'blanket', quantity: 99, expected_version: 1 }))).statusCode).toBe(403);
    expect((await h(ev('POST', '/stock/adjust', VOL, { collection_point: point, item: 'blanket', delta: 5 }))).statusCode).toBe(403);
    expect((await h(ev('POST', '/stock/adjust', VOL, { collection_point: point, item: 'blanket', delta: -51 }))).statusCode).toBe(403);
    const take = await h(ev('POST', '/stock/adjust', VOL, { collection_point: point, item: 'blanket', delta: -4 }));
    expect(JSON.parse(take.body!).entry.quantity).toBe(6);
    const tooMany = await h(ev('POST', '/stock/adjust', VOL, { collection_point: point, item: 'blanket', delta: -7 }));
    expect(tooMany.statusCode).toBe(409);
    expect(JSON.parse(tooMany.body!).error).toMatch(/Only 6 blanket left/);
    expect(JSON.parse((await h(ev('POST', '/stock/adjust', COORD, { collection_point: point, item: 'blanket', delta: 20 }))).body!).entry.quantity).toBe(26);
    expect((await h(ev('POST', '/stock/adjust', COORD, { collection_point: 'Nowhere', item: 'blanket', delta: 1 }))).statusCode).toBe(409);
  });

  it('validates input', async () => {
    const { h } = setup();
    const bad = [
      { collection_point: 'x', item: 'blanket', quantity: 1, expected_version: 0 },
      { collection_point: '<script>', item: 'blanket', quantity: 1, expected_version: 0 },
      { collection_point: point, item: 'gold', quantity: 1, expected_version: 0 },
      { collection_point: point, item: 'blanket', quantity: -1, expected_version: 0 },
      { collection_point: point, item: 'blanket', quantity: 1.5, expected_version: 0 },
      { collection_point: point, item: 'blanket', quantity: 1 },
    ];
    for (const b of bad) expect((await h(ev('PUT', '/stock', COORD, b))).statusCode).toBe(400);
    expect((await h(ev('POST', '/stock/adjust', COORD, { collection_point: point, item: 'blanket', delta: 0 }))).statusCode).toBe(400);
  });
});
