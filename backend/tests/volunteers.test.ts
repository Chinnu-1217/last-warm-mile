import { describe, expect, it } from 'vitest';
import { makeVolunteersHandler } from '../src/handlers/volunteers.js';
import type { HttpEvent } from '../src/lib/http.js';
import { MemoryVolunteerRepository } from '../src/repositories/volunteerRepository.js';

function ev(method: string, opts: { sub?: string; groups?: string; body?: unknown } = {}): HttpEvent {
  return {
    headers: {},
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    requestContext: {
      http: { method },
      ...(opts.sub ? { authorizer: { jwt: { claims: { sub: opts.sub, 'cognito:groups': opts.groups ?? '' } } } } : {}),
    },
  } as unknown as HttpEvent;
}

function setup() {
  const volunteers = new MemoryVolunteerRepository();
  let t = new Date('2026-12-18T10:00:00Z');
  const handler = makeVolunteersHandler(() => ({ volunteers, now: () => t }));
  return { volunteers, handler, later: () => (t = new Date('2026-12-18T11:00:00Z')) };
}
const body = (r: { body?: string }) => JSON.parse(r.body!);

describe('/volunteers/me', () => {
  it('requires sign-in', async () => {
    expect((await setup().handler(ev('GET'))).statusCode).toBe(401);
  });

  it('GET returns verification from groups and a null profile for new users', async () => {
    const { handler } = setup();
    expect(body(await handler(ev('GET', { sub: 'u1' })))).toEqual({ sub: 'u1', groups: [], verified: false, coordinator: false, profile: null });
    expect(body(await handler(ev('GET', { sub: 'u2', groups: '[volunteers]' })))).toMatchObject({ verified: true, coordinator: false });
    expect(body(await handler(ev('GET', { sub: 'c1', groups: '[coordinators]' })))).toMatchObject({ verified: true, coordinator: true });
  });

  it('PUT creates then updates only the caller’s own profile', async () => {
    const { handler, volunteers, later } = setup();
    const created = body(await handler(ev('PUT', { sub: 'u1', body: { name: '  Asha  ' } })));
    expect(created.profile).toEqual({ id: 'u1', name: 'Asha', active: true, verified: false, created_at: '2026-12-18T10:00:00.000Z', updated_at: '2026-12-18T10:00:00.000Z' });
    later();
    const updated = body(await handler(ev('PUT', { sub: 'u1', groups: '[volunteers]', body: { name: 'Asha K', active: false, id: 'someone-else' } })));
    expect(updated.profile).toMatchObject({ id: 'u1', name: 'Asha K', active: false, verified: true, created_at: '2026-12-18T10:00:00.000Z', updated_at: '2026-12-18T11:00:00.000Z' });
    expect(await volunteers.get('someone-else')).toBeNull();
  });

  it('validates the profile', async () => {
    const { handler } = setup();
    expect((await handler(ev('PUT', { sub: 'u1', body: { name: 'A' } }))).statusCode).toBe(400);
    expect((await handler(ev('PUT', { sub: 'u1', body: { name: 'x'.repeat(61) } }))).statusCode).toBe(400);
    expect((await handler(ev('PUT', { sub: 'u1' }))).statusCode).toBe(400);
    expect((await handler(ev('DELETE', { sub: 'u1' }))).statusCode).toBe(405);
  });
});
