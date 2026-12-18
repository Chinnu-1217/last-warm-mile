/**
 * Current air temperature from Open-Meteo (free, no API key): https://open-meteo.com/
 * Returns null on any failure so report ingestion never fails because of weather.
 */
export type TemperatureLookup = (lat: number, lon: number) => Promise<number | null>;

export function createOpenMeteoLookup(options: { baseUrl?: string; timeoutMs?: number; fetchImpl?: typeof fetch } = {}): TemperatureLookup {
  const baseUrl = options.baseUrl ?? 'https://api.open-meteo.com/v1/forecast';
  const timeoutMs = options.timeoutMs ?? 2500;
  const fetchImpl = options.fetchImpl ?? fetch;

  return async (lat, lon) => {
    const url = `${baseUrl}?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&current=temperature_2m`;
    try {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) {
        console.warn(JSON.stringify({ msg: 'open-meteo non-2xx', status: res.status }));
        return null;
      }
      const body = (await res.json()) as { current?: { temperature_2m?: unknown } };
      const t = body.current?.temperature_2m;
      return typeof t === 'number' && Number.isFinite(t) ? t : null;
    } catch (err) {
      console.warn(JSON.stringify({ msg: 'open-meteo lookup failed', error: String(err) }));
      return null;
    }
  };
}
