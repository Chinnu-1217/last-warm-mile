/**
 * Place-name geocoding with OpenStreetMap Nominatim (https://nominatim.org/release-docs/latest/api/Search/).
 *
 * Usage policy (https://operations.osmfoundation.org/policies/nominatim/) is enforced here:
 *   - an identifying User-Agent (configurable; never personal data of reporters)
 *   - at most 1 request per second per process (serialised queue)
 *   - results cached, so repeated landmarks are not re-queried
 * Search is BOUNDED to the configured city viewbox (DECISIONS D-002 / D-023): "station gate" must not
 * resolve to a station gate in another state. Returns null on any failure; never throws.
 */

export interface GeoPoint {
  lat: number;
  lon: number;
  display_name: string;
}
export type Geocoder = (placeText: string) => Promise<GeoPoint | null>;

export interface NominatimOptions {
  /** "minLon,minLat,maxLon,maxLat" of the service city. Required: unbounded search is too error-prone. */
  viewbox: string;
  /** Appended to the query to disambiguate, e.g. "Delhi". */
  cityName?: string;
  userAgent?: string;
  baseUrl?: string;
  countryCodes?: string;
  timeoutMs?: number;
  minIntervalMs?: number;
  cacheSize?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export const DEFAULT_USER_AGENT = 'LastWarmMile/0.1 (volunteer dispatch; set GEOCODER_USER_AGENT to add operator contact)';

export function parseViewbox(raw: string | undefined): [number, number, number, number] | null {
  if (!raw) return null;
  const parts = raw.split(',').map((p) => Number(p.trim()));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
  const [minLon, minLat, maxLon, maxLat] = parts as [number, number, number, number];
  if (minLon >= maxLon || minLat >= maxLat || Math.abs(minLat) > 90 || Math.abs(maxLat) > 90 || Math.abs(minLon) > 180 || Math.abs(maxLon) > 180) return null;
  return [minLon, minLat, maxLon, maxLat];
}

export function createNominatimGeocoder(opts: NominatimOptions): Geocoder {
  const box = parseViewbox(opts.viewbox);
  if (!box) throw new Error('Invalid viewbox; expected "minLon,minLat,maxLon,maxLat"');
  const baseUrl = opts.baseUrl ?? 'https://nominatim.openstreetmap.org/search';
  const fetchImpl = opts.fetchImpl ?? fetch;
  const sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const now = opts.now ?? Date.now;
  const minInterval = opts.minIntervalMs ?? 1100;
  const cacheSize = opts.cacheSize ?? 200;
  const cache = new Map<string, GeoPoint | null>();
  let queue: Promise<unknown> = Promise.resolve();
  let lastCallAt = -Infinity;

  const remember = (key: string, value: GeoPoint | null) => {
    if (cache.size >= cacheSize) cache.delete(cache.keys().next().value as string);
    cache.set(key, value);
  };

  /** Returns a point, null (definitively not found) or undefined (transient failure: not cached). */
  async function lookup(place: string): Promise<GeoPoint | null | undefined> {
    const wait = lastCallAt + minInterval - now();
    if (wait > 0) await sleep(wait);
    lastCallAt = now();
    const q = opts.cityName ? `${place}, ${opts.cityName}` : place;
    const params = new URLSearchParams({
      format: 'jsonv2',
      limit: '1',
      q,
      countrycodes: opts.countryCodes ?? 'in',
      viewbox: box!.join(','),
      bounded: '1',
    });
    try {
      const res = await fetchImpl(`${baseUrl}?${params}`, {
        headers: { 'user-agent': opts.userAgent ?? DEFAULT_USER_AGENT, accept: 'application/json' },
        signal: AbortSignal.timeout(opts.timeoutMs ?? 3000),
      });
      if (!res.ok) {
        console.warn(JSON.stringify({ msg: 'nominatim non-2xx', status: res.status }));
        return undefined;
      }
      const body = (await res.json()) as Array<{ lat?: unknown; lon?: unknown; display_name?: unknown }>;
      const hit = Array.isArray(body) ? body[0] : undefined;
      const lat = Number(hit?.lat);
      const lon = Number(hit?.lon);
      if (!hit) return null;
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return undefined;
      return { lat, lon, display_name: typeof hit.display_name === 'string' ? hit.display_name.slice(0, 200) : '' };
    } catch (err) {
      console.warn(JSON.stringify({ msg: 'nominatim lookup failed', error: String(err) }));
      return undefined;
    }
  }

  return async (placeText) => {
    const key = placeText.trim().toLowerCase().replace(/\s+/g, ' ');
    if (key.length < 3) return null;
    if (cache.has(key)) return cache.get(key) ?? null;
    // Serialise calls so the 1 req/s limit holds under concurrency.
    const result = queue.then(() => lookup(key));
    queue = result.catch(() => undefined);
    const point = await result;
    if (point !== undefined) remember(key, point);
    return point ?? null;
  };
}
