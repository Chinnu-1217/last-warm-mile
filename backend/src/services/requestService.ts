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

/** REPORT → EXTRACT → SCORE → STORE. Duplicate merging is added in Phase 6. */
export async function ingestReport(input: CreateReportInput, deps: ServiceDeps): Promise<AssistanceRequest> {
  const now = (deps.now ?? (() => new Date()))();
  const extracted = await deps.extract(input.text);
  const people = input.people ?? extracted.people;
  const location = await resolveLocation(input, extracted, deps);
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
    is_simulated: false,
    created_at: iso,
    updated_at: iso,
  };
  await deps.repo.create(request);
  return request;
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
