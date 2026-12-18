import { describe, expect, it, vi } from 'vitest';
import { createNominatimGeocoder, parseViewbox } from '../src/services/geocoder.js';

const VIEWBOX = '76.84,28.40,77.35,28.88'; // Delhi
const hit = [{ lat: '28.6427', lon: '77.2195', display_name: 'New Delhi Railway Station, Delhi' }];

function setup(responses: Array<() => Promise<Response>>) {
  let t = 0;
  const sleeps: number[] = [];
  const fetchImpl = vi.fn(async (_url: string, _init?: RequestInit) => responses.shift()!());
  const geocode = createNominatimGeocoder({
    viewbox: VIEWBOX,
    cityName: 'Delhi',
    fetchImpl: fetchImpl as unknown as typeof fetch,
    now: () => t,
    sleep: async (ms) => { sleeps.push(ms); t += ms; },
  });
  return { geocode, fetchImpl, sleeps, tick: (ms: number) => (t += ms) };
}
const json = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status });

describe('parseViewbox', () => {
  it('accepts minLon,minLat,maxLon,maxLat and rejects bad boxes', () => {
    expect(parseViewbox(VIEWBOX)).toEqual([76.84, 28.4, 77.35, 28.88]);
    for (const bad of [undefined, '', '1,2,3', 'a,b,c,d', '77,28,76,29', '0,95,1,96']) expect(parseViewbox(bad)).toBeNull();
  });
  it('refuses to build a geocoder without a valid viewbox', () => {
    expect(() => createNominatimGeocoder({ viewbox: 'nope' })).toThrow();
  });
});

describe('createNominatimGeocoder', () => {
  it('queries a bounded, city-qualified search with a User-Agent and parses the first hit', async () => {
    const { geocode, fetchImpl } = setup([json(hit)]);
    expect(await geocode('Station Gate')).toEqual({ lat: 28.6427, lon: 77.2195, display_name: 'New Delhi Railway Station, Delhi' });
    const [url, init] = fetchImpl.mock.calls[0]!;
    const u = new URL(url);
    expect(u.searchParams.get('q')).toBe('station gate, Delhi');
    expect(u.searchParams.get('bounded')).toBe('1');
    expect(u.searchParams.get('viewbox')).toBe('76.84,28.4,77.35,28.88');
    expect(u.searchParams.get('countrycodes')).toBe('in');
    expect((init!.headers as Record<string, string>)['user-agent']).toMatch(/^LastWarmMile/);
  });

  it('returns null for no results and caches that answer', async () => {
    const { geocode, fetchImpl } = setup([json([])]);
    expect(await geocode('nowhere place')).toBeNull();
    expect(await geocode('Nowhere  Place')).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('caches hits', async () => {
    const { geocode, fetchImpl } = setup([json(hit)]);
    await geocode('station gate');
    await geocode('station gate');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('returns null on HTTP errors / network failure and does NOT cache them', async () => {
    const { geocode, fetchImpl } = setup([json({}, 429), async () => { throw new Error('offline'); }, json(hit)]);
    expect(await geocode('station gate')).toBeNull();
    expect(await geocode('station gate')).toBeNull();
    expect(await geocode('station gate')).toMatchObject({ lat: 28.6427 });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('spaces requests at least ~1 s apart, even when called concurrently', async () => {
    const { geocode, sleeps } = setup([json(hit), json(hit), json(hit)]);
    await Promise.all([geocode('place one'), geocode('place two'), geocode('place three')]);
    expect(sleeps).toEqual([1100, 1100]);
  });

  it('skips lookups for very short place text', async () => {
    const { geocode, fetchImpl } = setup([]);
    expect(await geocode('ab')).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
