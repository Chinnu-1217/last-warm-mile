import { authHeaders, isSignedIn } from './identity';
import type { CloseReason, CreatedReport, IngestOutcome, RankedRequest, RequestStatus } from './types';

const BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') || '/api';

export class ApiError extends Error {
  constructor(public readonly status: number, message: string, public readonly details: string[] = []) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  const auth = await authHeaders();
  try {
    res = await fetch(`${BASE}${path}`, { ...init, headers: { 'content-type': 'application/json', ...auth, ...init?.headers } });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check your connection and try again.');
  }
  const body = (await res.json().catch(() => ({}))) as { error?: string; details?: string[] };
  if (res.status === 401 && auth.authorization) throw new ApiError(401, 'Your sign-in has expired. Please sign in again.');
  if (!res.ok) throw new ApiError(res.status, body.error ?? `Request failed (${res.status})`, body.details ?? []);
  return body as T;
}

export function submitReport(input: { text: string; lat?: number; lon?: number; people?: number }): Promise<{ request: CreatedReport; outcome?: IngestOutcome }> {
  return request('/reports', { method: 'POST', body: JSON.stringify(input) });
}

export function listRequests(params: { status?: RequestStatus; lat?: number; lon?: number; mine?: boolean } = {}): Promise<{ requests: RankedRequest[]; generated_at: string }> {
  const q = new URLSearchParams();
  if (params.status) q.set('status', params.status);
  if (params.mine) q.set('mine', '1');
  if (params.lat !== undefined && params.lon !== undefined) {
    q.set('lat', params.lat.toFixed(5));
    q.set('lon', params.lon.toFixed(5));
  }
  const qs = q.toString();
  // Signed-in volunteers use the authenticated route (JWT authorizer) which returns exact locations.
  const path = isSignedIn() ? '/volunteer/requests' : '/requests';
  return request(`${path}${qs ? `?${qs}` : ''}`);
}

export interface Me {
  sub: string;
  groups: string[];
  verified: boolean;
  coordinator: boolean;
  profile: { id: string; name: string; active: boolean; verified: boolean; created_at: string; updated_at: string } | null;
}

export function getMe(): Promise<Me> {
  return request('/volunteers/me');
}

export function saveProfile(input: { name: string; active?: boolean }): Promise<Me> {
  return request('/volunteers/me', { method: 'PUT', body: JSON.stringify(input) });
}

export function claimRequest(id: string): Promise<{ request: RankedRequest }> {
  return request(`/requests/${encodeURIComponent(id)}/claim`, { method: 'POST' });
}

export function deliverRequest(id: string, note?: string): Promise<{ request: RankedRequest }> {
  return request(`/requests/${encodeURIComponent(id)}/deliver`, { method: 'POST', body: JSON.stringify(note ? { note } : {}) });
}

/** CLAIMED → OPEN. The claimer, or a coordinator. */
export function releaseRequest(id: string): Promise<{ request: RankedRequest }> {
  return request(`/requests/${encodeURIComponent(id)}/release`, { method: 'POST' });
}

/** OPEN → CLOSED. Coordinators only. */
export function closeRequest(id: string, reason: CloseReason, note?: string): Promise<{ request: RankedRequest }> {
  return request(`/requests/${encodeURIComponent(id)}/close`, { method: 'POST', body: JSON.stringify(note ? { reason, note } : { reason }) });
}

export interface DirectoryVolunteer {
  sub: string;
  email?: string;
  name: string | null;
  status: string;
  enabled: boolean;
  verified: boolean;
  coordinator: boolean;
  created_at?: string;
}

export function listVolunteers(): Promise<{ volunteers: DirectoryVolunteer[] }> {
  return request('/coordinator/volunteers');
}

export function setVolunteerVerified(sub: string, verified: boolean): Promise<{ volunteer: DirectoryVolunteer }> {
  return request(`/coordinator/volunteers/${encodeURIComponent(sub)}/${verified ? 'verify' : 'unverify'}`, { method: 'POST' });
}

export type StockItemType = 'blanket' | 'food' | 'medicine' | 'clothing';
export interface StockEntry {
  collection_point: string;
  item: StockItemType;
  quantity: number;
  version: number;
  updated_at: string;
  updated_by: string;
}

export function listStock(): Promise<{ stock: StockEntry[] }> {
  return request('/stock');
}

/** Coordinators. expected_version 0 creates a new entry; otherwise it must match (409 if someone else saved first). */
export function setStock(input: { collection_point: string; item: StockItemType; quantity: number; expected_version: number }): Promise<{ entry: StockEntry }> {
  return request('/stock', { method: 'PUT', body: JSON.stringify(input) });
}

/** Negative delta = items taken (volunteers: 1–50). Coordinators may also add. */
export function adjustStock(input: { collection_point: string; item: StockItemType; delta: number }): Promise<{ entry: StockEntry }> {
  return request('/stock/adjust', { method: 'POST', body: JSON.stringify(input) });
}

export type AudioType = 'audio/webm' | 'audio/ogg' | 'audio/mp4';
export interface UploadTicket { id: string; url: string; fields: Record<string, string>; max_bytes: number; expires_in: number }
export type TranscriptStatus =
  | { id: string; status: 'IN_PROGRESS' }
  | { id: string; status: 'COMPLETED'; text: string; language: string | null }
  | { id: string; status: 'FAILED'; reason: string };

export function requestVoiceUpload(type: AudioType): Promise<UploadTicket> {
  return request('/voice/upload', { method: 'POST', body: JSON.stringify({ type }) });
}

/** Uploads straight to the private S3 bucket with the presigned POST (S3 enforces size and type). */
export async function uploadVoice(ticket: UploadTicket, audio: Blob): Promise<void> {
  const form = new FormData();
  for (const [k, v] of Object.entries(ticket.fields)) form.append(k, v);
  form.append('file', audio);
  let res: Response;
  try {
    res = await fetch(ticket.url, { method: 'POST', body: form });
  } catch {
    throw new ApiError(0, 'Could not upload the recording. Check your connection and try again.');
  }
  if (!res.ok) throw new ApiError(res.status, res.status === 400 ? 'The recording is too short or too long.' : 'Could not upload the recording.');
}

export function startTranscription(id: string): Promise<{ id: string; status: 'IN_PROGRESS' }> {
  return request('/voice/transcribe', { method: 'POST', body: JSON.stringify({ id }) });
}

export function getTranscription(id: string): Promise<TranscriptStatus> {
  return request(`/voice/transcribe/${encodeURIComponent(id)}`);
}
