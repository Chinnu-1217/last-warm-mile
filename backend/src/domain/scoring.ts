import type { ScoreBreakdown } from './types.js';

/**
 * Explainable priority score (see DECISIONS.md D-005):
 *
 *   score = tempWeight + peopleWeight + waitWeight + confidenceBonus
 *   tempWeight      = max(0, 10 - tempC) * 4
 *   peopleWeight    = min(people, 6) * 3
 *   waitWeight      = hoursWaiting * 5
 *   confidenceBonus = 5 * independentReports   (independent duplicates = reports_count - 1)
 *
 * Pure function: no I/O, deterministic, unit-tested.
 */
export const SCORE_WEIGHTS = {
  tempThresholdC: 10,
  tempPerDegree: 4,
  peopleCap: 6,
  perPerson: 3,
  perHourWaiting: 5,
  perIndependentReport: 5,
} as const;

export interface ScoreInput {
  /** Temperature in °C; null when unknown (temperature then contributes 0). */
  tempC: number | null;
  people: number;
  hoursWaiting: number;
  /** Number of independent reports beyond the first (duplicates merged into this request). */
  independentReports: number;
}

export interface ScoreResult {
  score: number;
  reason: string;
  breakdown: ScoreBreakdown;
}

const round1 = (n: number): number => Math.round(n * 10) / 10;

export function computeScore(input: ScoreInput): ScoreResult {
  const w = SCORE_WEIGHTS;
  const people = Math.max(0, Math.floor(input.people));
  const hours = Math.max(0, input.hoursWaiting);
  const independent = Math.max(0, Math.floor(input.independentReports));

  const breakdown: ScoreBreakdown = {
    temp_weight: input.tempC === null ? 0 : round1(Math.max(0, w.tempThresholdC - input.tempC) * w.tempPerDegree),
    people_weight: Math.min(people, w.peopleCap) * w.perPerson,
    wait_weight: round1(hours * w.perHourWaiting),
    confidence_bonus: independent * w.perIndependentReport,
  };
  const score = round1(
    breakdown.temp_weight + breakdown.people_weight + breakdown.wait_weight + breakdown.confidence_bonus,
  );
  return { score, breakdown, reason: buildReason(input.tempC, people, hours, independent) };
}

/** Human-readable reason, e.g. "4°C tonight, 2 people, waiting 3 h, 1 independent report". */
export function buildReason(tempC: number | null, people: number, hours: number, independent: number): string {
  const parts: string[] = [];
  parts.push(tempC === null ? 'temperature unknown' : `${Math.round(tempC)}°C now`);
  parts.push(`${people} ${people === 1 ? 'person' : 'people'}`);
  parts.push(`waiting ${formatHours(hours)}`);
  if (independent > 0) parts.push(`${independent} more independent ${independent === 1 ? 'report' : 'reports'}`);
  return parts.join(', ');
}

export function formatHours(hours: number): string {
  if (hours < 1) return `${Math.max(0, Math.round(hours * 60))} min`;
  return `${round1(hours)} h`;
}

export function hoursBetween(fromIso: string, to: Date): number {
  const ms = to.getTime() - new Date(fromIso).getTime();
  return Math.max(0, ms / 3_600_000);
}
