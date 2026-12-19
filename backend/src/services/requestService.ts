import { randomUUID } from 'node:crypto';
import { distanceKm, coarsen } from '../domain/geo.js';
import { computeScore, hoursBetween } from '../domain/scoring.js';
import type { AssistanceRequest, CloseReason, ExtractedReport, RequestStatus } from '../domain/types.js';
import type { CreateReportInput } from '../domain/validation.js';
import type { RequestRepository } from '../repositories/requestRepository.js';
import type { Geocoder } from './geocoder.js';
import type { TemperatureLookup } from './weather.js';

export type Extractor = (text: string) => Promise<ExtractedReport>;

export interface ServiceDeps {
  repo: RequestRepository;
  extract: Extractor;
  temperature: TemperatureLookup;
  /** Optional: when absent (no city configured), reports without coordinates are rejected. */
  geocode?: Geocoder;
  now?: () => Date;
  newId?: () => string;
  /** Demo seeding only (backend/scripts/seed-demo.ts); never set by an API handler. Marks new requests simulated. */
  simulated?: boolean;
}

/** Thrown when a report has no coordinates and its place text cannot be geocoded. Handlers map it to 422. */
export class UnresolvableLocationError extends Error {
  constructor(public readonly placeText: string | null) {
    super(placeText ? `Could not find "${placeText}" on the map` : 'No location given and no place mentioned');
  }
}

async function resolveLocation(input: CreateReportInput, extracted: ExtractedReport, deps: ServiceDeps) {
  if (input.lat !== undefined && input.lon !== undefined) return { lat: input.lat, lon: input.lon, source: 'device' as const };
  if (!extracted.place_text || !deps.geocode) throw new UnresolvableLocationError(extracted.place_text);
  const point = await deps.geocode(extracted.place_text);
  if (!point) throw new UnresolvableLocationError(extracted.place_text);
  return { lat: point.lat, lon: point.lon, source: 'geocoded' as const };
}

/** Duplicate window (D-039): an OPEN request with the same need, this close, reported this recently. */
export const DUPLICATE_RADIUS_KM = 0.15;
export const DUPLICATE_WINDOW_HOURS = 2;
const MAX_SOURCE_TEXTS = 10;
const MAX_URGENCY_WORDS = 10;
const MERGE_ATTEMPTS = 3;

/** new = stored as a new request; merged = counted as an independent report on an existing one;
 *  repeat = same text already on that request (not counted again). */
export type IngestOutcome = 'new' | 'merged' | 'repeat';
export interface IngestResult {
  request: AssistanceRequest;
  outcome: IngestOutcome;
}

/** Lower-case, collapse whitespace and punctuation: "2 log, Gate ke paas!" ≡ "2 log gate ke paas". */
export function normalizeReportText(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** The nearest OPEN request this report duplicates, or null. */
export function findDuplicate(
  candidates: AssistanceRequest[],
  report: { lat: number; lon: number; need: AssistanceRequest['need'] },
  now: Date,
): AssistanceRequest | null {
  let best: { r: AssistanceRequest; d: number } | null = null;
  for (const r of candidates) {
    if (r.status !== 'OPEN' || r.need !== report.need) continue;
    const lastSeen = r.last_report_at ?? r.created_at;
    if (hoursBetween(lastSeen, now) > DUPLICATE_WINDOW_HOURS) continue;
    const d = distanceKm(report.lat, report.lon, r.lat, r.lon);
    if (d <= DUPLICATE_RADIUS_KM && (!best || d < best.d)) best = { r, d };
  }
  return best?.r ?? null;
}

/** REPORT → EXTRACT → (MERGE with a nearby duplicate | SCORE → STORE). */
export async function ingestReport(input: CreateReportInput, deps: ServiceDeps): Promise<IngestResult> {
  const now = (deps.now ?? (() => new Date()))();
  const extracted = await deps.extract(input.text);
  const people = input.people ?? extracted.people;
  const location = await resolveLocation(input, extracted, deps);

  // Duplicate merge (D-039). Optimistic: re-read and retry if another report changed the request meanwhile.
  for (let attempt = 0; attempt < MERGE_ATTEMPTS; attempt++) {
    const open = await deps.repo.listByStatus('OPEN', 500);
    const dup = findDuplicate(open, { lat: location.lat, lon: location.lon, need: extracted.need }, now);
    if (!dup) break;
    const normalized = normalizeReportText(input.text);
    if (dup.source_texts.some((t) => normalizeReportText(t) === normalized)) {
      return { request: rescore(dup, now), outcome: 'repeat' };
    }
    const merged = await deps.repo.merge(dup.id, dup.updated_at, {
      reports_count: dup.reports_count + 1,
      people: Math.max(dup.people, people),
      source_texts: [...dup.source_texts, input.text].slice(-MAX_SOURCE_TEXTS),
      urgency_words: [...new Set([...dup.urgency_words, ...extracted.urgency_words])].slice(0, MAX_URGENCY_WORDS),
      at: now.toISOString(),
    });
    if (merged) return { request: rescore(merged, now), outcome: 'merged' };
  }

  const tempC = await deps.temperature(location.lat, location.lon);
  const scored = computeScore({ tempC, people, hoursWaiting: 0, independentReports: 0 });
  const iso = now.toISOString();

  const request: AssistanceRequest = {
    id: (deps.newId ?? randomUUID)(),
    lat: location.lat,
    lon: location.lon,
    location_source: location.source,
    people,
    need: extracted.need,
    place_text: extracted.place_text,
    status: 'OPEN',
    reports_count: 1,
    score: scored.score,
    reason: scored.reason,
    score_breakdown: scored.breakdown,
    temp_c: tempC,
    urgency_words: extracted.urgency_words,
    source_texts: [input.text],
    extraction_method: extracted.method,
    is_simulated: deps.simulated === true,
    created_at: iso,
    updated_at: iso,
  };
  await deps.repo.create(request);
  return { request, outcome: 'new' };
}

/** Re-scores a stored request as of `now` (waiting time grows, so scores must be fresh at read time). */
export function rescore(request: AssistanceRequest, now: Date): AssistanceRequest {
  const scored = computeScore({
    tempC: request.temp_c,
    people: request.people,
    hoursWaiting: hoursBetween(request.created_at, now),
    independentReports: request.reports_count - 1,
  });
  return { ...request, score: scored.score, reason: scored.reason, score_breakdown: scored.breakdown };
}

export interface RankedRequest extends AssistanceRequest {
  distance_km: number | null;
  location_precision: 'exact' | 'approximate';
}

export interface ListOptions {
  status: RequestStatus;
  limit: number;
  /** Only requests claimed by this volunteer ("My claims"). */
  claimedBy?: string;
  origin?: { lat: number; lon: number };
  /** When false, coordinates are coarsened (~1 km) and raw report text is hidden. */
  exactLocation: boolean;
}

export async function listRankedRequests(opts: ListOptions, deps: Pick<ServiceDeps, 'repo' | 'now'>): Promise<RankedRequest[]> {
  const now = (deps.now ?? (() => new Date()))();
  const items = (await deps.repo.listByStatus(opts.status, 500)).filter((r) => !opts.claimedBy || r.claimed_by === opts.claimedBy);
  // OPEN: most urgent first. CLAIMED/DELIVERED: most recently updated first.
  const ranked =
    opts.status === 'OPEN'
      ? items.map((r) => rescore(r, now)).sort((a, b) => b.score - a.score || a.created_at.localeCompare(b.created_at))
      : items.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  return ranked
    .slice(0, opts.limit)
    .map((r) => {
      const distance = opts.origin ? Math.round(distanceKm(opts.origin.lat, opts.origin.lon, r.lat, r.lon) * 10) / 10 : null;
      if (opts.exactLocation) return { ...r, distance_km: distance, location_precision: 'exact' as const };
      return {
        ...r,
        lat: coarsen(r.lat),
        lon: coarsen(r.lon),
        source_texts: [],
        claimed_by: undefined,
        released_by: undefined,
        closed_by: undefined,
        closed_note: undefined,
        distance_km: distance,
        location_precision: 'approximate' as const,
      };
    });
}

/** Volunteer claims an OPEN request. Exactly one concurrent claim wins (conditional write). */
export async function claimRequest(id: string, volunteerId: string, deps: Pick<ServiceDeps, 'repo' | 'now'>): Promise<AssistanceRequest> {
  const at = (deps.now ?? (() => new Date()))().toISOString();
  return deps.repo.claim(id, volunteerId, at);
}

/** The claiming volunteer marks the request delivered, optionally with a short note. */
export async function deliverRequest(
  id: string,
  volunteerId: string,
  note: string | undefined,
  deps: Pick<ServiceDeps, 'repo' | 'now'>,
): Promise<AssistanceRequest> {
  const at = (deps.now ?? (() => new Date()))().toISOString();
  return deps.repo.deliver(id, volunteerId, at, note || undefined);
}

/** CLAIMED → OPEN: the claimer gives it back, or a coordinator frees a stuck claim. */
export async function releaseRequest(id: string, actorId: string, asCoordinator: boolean, deps: Pick<ServiceDeps, 'repo' | 'now'>): Promise<AssistanceRequest> {
  const at = (deps.now ?? (() => new Date()))().toISOString();
  return deps.repo.release(id, actorId, asCoordinator, at);
}

/** OPEN → CLOSED by a coordinator (test, duplicate, invalid, resolved elsewhere...). */
export async function closeRequest(
  id: string,
  actorId: string,
  reason: CloseReason,
  note: string | undefined,
  deps: Pick<ServiceDeps, 'repo' | 'now'>,
): Promise<AssistanceRequest> {
  const at = (deps.now ?? (() => new Date()))().toISOString();
  return deps.repo.close(id, actorId, reason, note || undefined, at);
}
