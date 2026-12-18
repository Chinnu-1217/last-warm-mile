/** Great-circle distance in kilometres (haversine). */
export function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/**
 * Coarsen coordinates for public (unauthenticated) views: 2 decimals ≈ 1.1 km.
 * Exact locations are only for logged-in volunteers (privacy rule, PROJECT_CONTEXT.md §Safety).
 */
export function coarsen(value: number): number {
  return Math.round(value * 100) / 100;
}
