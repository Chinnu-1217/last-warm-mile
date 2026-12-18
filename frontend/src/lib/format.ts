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
