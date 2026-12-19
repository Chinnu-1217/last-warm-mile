import { hoursBetween } from './scoring.js';
import type { AssistanceRequest } from './types.js';

/** Defaults for the scheduled check (D-040). Overridable via env in the Lambda. */
export const ALERT_DEFAULTS = {
  /** "critical" band, same as the cards (frontend priorityBand). */
  escalateScore: 50,
  /** Only escalate requests nobody has claimed for this long. */
  escalateAfterMinutes: 30,
  /** A claim older than this without delivery may be stuck. */
  staleClaimHours: 2,
} as const;

export type AlertThresholds = { escalateScore: number; escalateAfterMinutes: number; staleClaimHours: number };

/** OPEN, critical (score already rescored to `now`), unclaimed for long enough, not alerted before. */
export function selectEscalations(open: AssistanceRequest[], now: Date, t: AlertThresholds = ALERT_DEFAULTS): AssistanceRequest[] {
  return open.filter(
    (r) => r.status === 'OPEN' && !r.escalated_at && r.score >= t.escalateScore && hoursBetween(r.created_at, now) * 60 >= t.escalateAfterMinutes,
  );
}

/** CLAIMED for longer than the threshold, not alerted before. */
export function selectStaleClaims(claimed: AssistanceRequest[], now: Date, t: AlertThresholds = ALERT_DEFAULTS): AssistanceRequest[] {
  return claimed.filter((r) => r.status === 'CLAIMED' && !r.stale_claim_alerted_at && r.claimed_at && hoursBetween(r.claimed_at, now) >= t.staleClaimHours);
}

function waited(fromIso: string, now: Date): string {
  const min = Math.round(hoursBetween(fromIso, now) * 60);
  return min < 90 ? `${min} min` : `${(min / 60).toFixed(1)} h`;
}

/**
 * Plain-text alert for coordinators. Deliberately WITHOUT coordinates, report text or volunteer ids: email is
 * forwarded and stored outside our control. Coordinators open the dashboard (signed in) for details.
 */
export function formatAlert(escalated: AssistanceRequest[], stale: AssistanceRequest[], now: Date, appUrl?: string): { subject: string; message: string } {
  const lines: string[] = [];
  if (escalated.length) {
    lines.push(`${escalated.length} critical request(s) not claimed yet:`);
    for (const r of escalated) lines.push(`  - ${r.need} for ${r.people}${r.place_text ? ` near ${r.place_text}` : ''} · score ${Math.round(r.score)} · waiting ${waited(r.created_at, now)}`);
    lines.push('');
  }
  if (stale.length) {
    lines.push(`${stale.length} claim(s) not delivered after a long time (volunteer may be stuck):`);
    for (const r of stale) lines.push(`  - ${r.need} for ${r.people}${r.place_text ? ` near ${r.place_text}` : ''} · claimed ${waited(r.claimed_at!, now)} ago`);
    lines.push('');
  }
  lines.push(appUrl ? `Open the Coordinator tab: ${appUrl.replace(/\/$/, '')}/coordinator` : 'Open the Coordinator tab in the app.');
  lines.push('You get one alert per request. Release a stuck claim so another volunteer can take it.');
  const parts = [escalated.length ? `${escalated.length} critical unclaimed` : '', stale.length ? `${stale.length} stuck claim(s)` : ''].filter(Boolean);
  return { subject: `Last Warm Mile: ${parts.join(', ')}`.slice(0, 99), message: lines.join('\n') };
}
