// Mirrors backend/src/domain/types.ts (API response shapes). Keep in sync.
export type RequestStatus = 'OPEN' | 'CLAIMED' | 'DELIVERED';
export type NeedType = 'blanket' | 'food' | 'medicine' | 'shelter' | 'clothing' | 'other';

export interface ScoreBreakdown {
  temp_weight: number;
  people_weight: number;
  wait_weight: number;
  confidence_bonus: number;
}

export interface CreatedReport {
  id: string;
  people: number;
  need: NeedType;
  place_text: string | null;
  location_source: 'device' | 'geocoded';
  urgency_words: string[];
  score: number;
  reason: string;
  score_breakdown: ScoreBreakdown;
  temp_c: number | null;
  extraction_method: 'rules' | 'bedrock';
  status: RequestStatus;
  created_at: string;
}

export interface RankedRequest {
  id: string;
  lat: number;
  lon: number;
  /** Optional: requests stored before Phase 2.2 do not have it. */
  location_source?: 'device' | 'geocoded';
  people: number;
  need: NeedType;
  place_text: string | null;
  status: RequestStatus;
  reports_count: number;
  score: number;
  reason: string;
  score_breakdown: ScoreBreakdown;
  temp_c: number | null;
  urgency_words: string[];
  source_texts: string[];
  extraction_method: 'rules' | 'bedrock';
  is_simulated: boolean;
  created_at: string;
  claimed_by?: string;
  claimed_at?: string;
  delivered_at?: string;
  delivery_note?: string;
  distance_km: number | null;
  location_precision: 'exact' | 'approximate';
}
