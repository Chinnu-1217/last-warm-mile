/** Map defaults. Tiles: OpenStreetMap standard tiles (attribution required; fine for low traffic, see
 *  https://operations.osmfoundation.org/policies/tiles/). Override the start view with VITE_MAP_CENTER="lat,lon". */
export const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const TILE_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

function parseCenter(raw: string | undefined): [number, number] | null {
  const [lat, lon] = (raw ?? '').split(',').map(Number);
  return lat !== undefined && lon !== undefined && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180
    ? [lat, lon]
    : null;
}

/** Varanasi (Godowlia) unless configured. */
export const DEFAULT_CENTER: [number, number] = parseCenter(import.meta.env.VITE_MAP_CENTER as string | undefined) ?? [25.3109, 83.0107];
export const DEFAULT_ZOOM = 13;

/** Public (approximate) locations are rounded to 2 decimals (≈ 1.1 km), so draw an area, not a pin. */
export const APPROX_RADIUS_M = 700;

export const BAND_COLOR = { critical: '#e5484d', high: '#f08a4b', medium: '#e2b93b', low: '#5fa8d3' } as const;
