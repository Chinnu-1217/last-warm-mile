export const PILOT = { name: 'Varanasi', west: 82.85, south: 25.20, east: 83.10, north: 25.45 } as const;
export type Scope = 'city' | '5km' | '10km';
type Point = { lat: number; lon: number };
type Row = Point & { distance_km: number | null; location_precision?: 'exact' | 'approximate' };

export function inPilot({ lat, lon }: Point): boolean {
  return Number.isFinite(lat) && Number.isFinite(lon) &&
    lat >= PILOT.south && lat <= PILOT.north &&
    lon >= PILOT.west && lon <= PILOT.east;
}

export function pilotQueue<T extends Row>(rows: readonly T[], scope: Scope,
  origin: Point | null, distancesCurrent: boolean) {
  const local: T[] = [], review: T[] = [];
  for (const row of rows) {
    const { lat, lon } = row;
    // Rounded public points within half a grid cell of an edge need review.
    const edge = row.location_precision !== 'exact' &&
      Math.min(lat - PILOT.south, PILOT.north - lat,
        lon - PILOT.west, PILOT.east - lon) <= 0.005001;
    if (inPilot(row) && !edge) local.push(row);
    else review.push(row);
  }
  const usable = origin && inPilot(origin) && distancesCurrent;
  const effective: Scope = usable ? scope : 'city';
  const radius = effective === '5km' ? 5 : 10;
  const visible = effective === 'city' ? local : local.filter(({ distance_km: d }) =>
    d != null && Number.isFinite(d) && d >= 0 && d <= radius);
  return { visible, review, effective, origin: effective === 'city' ? null : origin };
}

/** Leaflet order is [lat, lon]: [[south, west], [north, east]]. */
export const PILOT_BOUNDS: [[number, number], [number, number]] = [[PILOT.south, PILOT.west], [PILOT.north, PILOT.east]];

/** True when both points exist and are the same coordinates (distances belong to that origin). */
export function sameOrigin(a: Point | null | undefined, b: Point | null | undefined): boolean {
  return Boolean(a && b && a.lat === b.lat && a.lon === b.lon);
}

/** Keep a selected request only while it is still in the displayed list (a refresh may remove it). */
export function keepSelection(selectedId: string | null, rows: readonly { id: string }[]): string | null {
  return selectedId !== null && rows.some((r) => r.id === selectedId) ? selectedId : null;
}
