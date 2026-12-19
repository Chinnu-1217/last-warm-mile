/**
 * Core domain types shared by every Lambda handler.
 * Field names follow the data model in PROJECT_CONTEXT.md (snake_case = stored attribute names).
 */

/** CLOSED = removed by a coordinator (test, duplicate, invalid...) without a delivery. */
export const REQUEST_STATUSES = ['OPEN', 'CLAIMED', 'DELIVERED', 'CLOSED'] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const NEED_TYPES = ['blanket', 'food', 'medicine', 'shelter', 'clothing', 'other'] as const;
export type NeedType = (typeof NEED_TYPES)[number];

/** How the structured fields were produced. 'rules' = local heuristic, 'bedrock' = Amazon Bedrock LLM. */
export type ExtractionMethod = 'rules' | 'bedrock';
export type LocationSource = 'device' | 'geocoded';

export interface ScoreBreakdown {
  temp_weight: number;
  people_weight: number;
  wait_weight: number;
  confidence_bonus: number;
}

export interface AssistanceRequest {
  id: string;
  lat: number;
  lon: number;
  /** 'device' = reporter's GPS / entered coordinates; 'geocoded' = derived from place_text via Nominatim (less precise). */
  location_source: LocationSource;
  people: number;
  need: NeedType;
  /** Free-text place description extracted from the report, e.g. "station gate". */
  place_text: string | null;
  status: RequestStatus;
  reports_count: number;
  score: number;
  reason: string;
  score_breakdown: ScoreBreakdown;
  /** Temperature (°C) at the location when last scored; null if weather lookup failed. */
  temp_c: number | null;
  urgency_words: string[];
  /** Original report text(s); kept for coordinators. Never contains photos. */
  source_texts: string[];
  extraction_method: ExtractionMethod;
  /** True for demo/sample data. The UI must label these as SIMULATED. */
  is_simulated: boolean;
  created_at: string;
  updated_at: string;
  claimed_by?: string;
  claimed_at?: string;
  delivered_at?: string;
  /** Optional note from the volunteer at delivery (≤ 300 chars, no names/photos). */
  delivery_note?: string;
  closed_by?: string;
  closed_at?: string;
  closed_reason?: CloseReason;
  closed_note?: string;
  /** Last time a duplicate report was merged in (D-039). */
  last_report_at?: string;
  /** Set once by the scheduled check when an alert was sent (D-040). */
  escalated_at?: string;
  stale_claim_alerted_at?: string;
  /** Last time a claim was released back to OPEN (claimer gave up, or a coordinator freed it). */
  released_at?: string;
  released_by?: string;
}

export const CLOSE_REASONS = ['test', 'duplicate', 'invalid', 'resolved', 'other'] as const;
export type CloseReason = (typeof CLOSE_REASONS)[number];

/** One row per claimed request (Claims table, PK request_id). */
export interface Claim {
  request_id: string;
  volunteer_id: string;
  claimed_at: string;
  delivered_at?: string;
  note?: string;
}

/** Output of the extraction step (rules or Bedrock), before scoring and storage. */
export interface ExtractedReport {
  place_text: string | null;
  people: number;
  need: NeedType;
  urgency_words: string[];
  method: ExtractionMethod;
}
