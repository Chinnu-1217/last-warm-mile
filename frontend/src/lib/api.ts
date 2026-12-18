import type { CreatedReport, RankedRequest, RequestStatus } from './types';

const BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') || '/api';

export class ApiError extends Error {
  constructor(public readonly status: number, message: string, public readonly details: string[] = []) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, { ...init, headers: { 'content-type': 'application/json', ...init?.headers } });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check your connection and try again.');
  }
  const body = (await res.json().catch(() => ({}))) as { error?: string; details?: string[] };
  if (!res.ok) throw new ApiError(res.status, body.error ?? `Request failed (${res.status})`, body.details ?? []);
  return body as T;
}

export function submitReport(input: { text: string; lat?: number; lon?: number; people?: number }): Promise<{ request: CreatedReport }> {
  return request('/reports', { method: 'POST', body: JSON.stringify(input) });
}

export function listRequests(params: { status?: RequestStatus; lat?: number; lon?: number } = {}): Promise<{ requests: RankedRequest[]; generated_at: string }> {
  const q = new URLSearchParams();
  if (params.status) q.set('status', params.status);
  if (params.lat !== undefined && params.lon !== undefined) {
    q.set('lat', params.lat.toFixed(5));
    q.set('lon', params.lon.toFixed(5));
  }
  const qs = q.toString();
  return request(`/requests${qs ? `?${qs}` : ''}`);
}
