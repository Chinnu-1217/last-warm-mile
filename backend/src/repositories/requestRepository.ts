import type { AssistanceRequest, CloseReason, RequestStatus } from '../domain/types.js';

export type AlertField = 'escalated_at' | 'stale_claim_alerted_at';

/** Fields a duplicate merge rewrites (computed by the service from the current request + the new report). */
export interface MergePatch {
  reports_count: number;
  people: number;
  source_texts: string[];
  urgency_words: string[];
  at: string;
}

/** Storage port for assistance requests. Handlers depend on this interface only. */
export interface RequestRepository {
  /** Inserts a new request. Throws if the id already exists. */
  create(request: AssistanceRequest): Promise<void>;
  get(id: string): Promise<AssistanceRequest | null>;
  /** Returns up to `max` requests with the given status (unordered; ranking happens in the service). */
  listByStatus(status: RequestStatus, max: number): Promise<AssistanceRequest[]>;
  /**
   * Atomically OPEN → CLAIMED and records the claim. Exactly one concurrent caller can win.
   * Throws NotFoundError (no such request) or ConflictError (not OPEN any more).
   */
  claim(id: string, volunteerId: string, at: string): Promise<AssistanceRequest>;
  /**
   * Atomically CLAIMED → DELIVERED, only by the volunteer who claimed it.
   * Throws NotFoundError, ForbiddenError (claimed by someone else) or ConflictError (not CLAIMED).
   */
  deliver(id: string, volunteerId: string, at: string, note?: string): Promise<AssistanceRequest>;
  /**
   * Atomically CLAIMED → OPEN and deletes the claim. Only the claimer, or a coordinator (`asCoordinator`).
   * Throws NotFoundError, ForbiddenError (someone else's claim) or ConflictError (not CLAIMED).
   */
  release(id: string, actorId: string, asCoordinator: boolean, at: string): Promise<AssistanceRequest>;
  /**
   * Merges a duplicate report into an OPEN request (D-039). Applied only if the request is still OPEN and
   * unchanged since it was read (`updated_at = expectedUpdatedAt`); returns null when that check fails, so the
   * caller can re-read and retry, or create a new request.
   */
  merge(id: string, expectedUpdatedAt: string, patch: MergePatch): Promise<AssistanceRequest | null>;
  /**
   * Records that an alert was sent (sets `field` once). True only for the caller that set it, and only if the
   * request still has `status`; this is what makes alerts go out once even if two checks overlap (D-040).
   */
  markAlerted(id: string, field: AlertField, status: 'OPEN' | 'CLAIMED', at: string): Promise<boolean>;
  /** Undoes markAlerted (only if it still holds `at`), so a failed send is retried by the next check. */
  clearAlerted(id: string, field: AlertField, at: string): Promise<void>;
  /**
   * Demo cleanup: deletes a request (and its claim) ONLY if `is_simulated = true`. Returns false otherwise,
   * so seed cleanup can never remove a real report.
   */
  deleteSimulated(id: string): Promise<boolean>;
  /** Atomically OPEN → CLOSED (coordinators only; enforced by the handler). Throws NotFoundError or ConflictError. */
  close(id: string, actorId: string, reason: CloseReason, note: string | undefined, at: string): Promise<AssistanceRequest>;
}
