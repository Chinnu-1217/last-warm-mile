import type { NeedType, ScoreBreakdown } from './types';

export const NEED_LABEL: Record<NeedType, string> = {
  blanket: 'Blanket',
  food: 'Food',
  medicine: 'Medicine',
  shelter: 'Shelter',
  clothing: 'Warm clothing',
  other: 'Other help',
};

/** Colour band used by cards and (Phase 5) map markers. */
export function priorityBand(score: number): 'critical' | 'high' | 'medium' | 'low' {
  if (score >= 50) return 'critical';
  if (score >= 35) return 'high';
  if (score >= 20) return 'medium';
  return 'low';
}

export function timeAgo(iso: string, now: Date = new Date()): string {
  const mins = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const h = Math.floor(mins / 60);
  return h < 24 ? `${h} h ${mins % 60} min ago` : `${Math.floor(h / 24)} d ago`;
}

export function formatDistance(km: number | null): string | null {
  if (km === null) return null;
  return km < 1 ? `${Math.round(km * 1000)} m away` : `${km.toFixed(1)} km away`;
}

export function breakdownParts(b: ScoreBreakdown): Array<{ label: string; value: number }> {
  return [
    { label: 'Cold', value: b.temp_weight },
    { label: 'People', value: b.people_weight },
    { label: 'Waiting', value: b.wait_weight },
    { label: 'Extra reports', value: b.confidence_bonus },
  ];
}

/** OpenStreetMap link for an exact location (only available to signed-in volunteers). */
export function mapLink(lat: number, lon: number): string {
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=18/${lat}/${lon}`;
}

/** Turn-by-turn directions to an exact location (Google Maps URLs API; opens the maps app on phones). */
export function directionsLink(lat: number, lon: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`;
}

/** Same thresholds as the backend's scheduled check (backend/src/domain/alerts.ts, D-040). */
export const ATTENTION = { escalateScore: 50, escalateAfterMinutes: 30, staleClaimHours: 2 } as const;

/** Critical and unclaimed for ≥ 30 min, or claimed ≥ 2 h ago without delivery. */
export function needsAttention(r: { status: string; score: number; created_at: string; claimed_at?: string }, now: Date = new Date()): 'critical-unclaimed' | 'stuck-claim' | null {
  const minutes = (iso: string) => (now.getTime() - new Date(iso).getTime()) / 60_000;
  if (r.status === 'OPEN' && r.score >= ATTENTION.escalateScore && minutes(r.created_at) >= ATTENTION.escalateAfterMinutes) return 'critical-unclaimed';
  if (r.status === 'CLAIMED' && r.claimed_at && minutes(r.claimed_at) >= ATTENTION.staleClaimHours * 60) return 'stuck-claim';
  return null;
}
