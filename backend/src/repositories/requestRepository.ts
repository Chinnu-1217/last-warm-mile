import type { AssistanceRequest, CloseReason, RequestStatus } from '../domain/types.js';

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
  /** Atomically OPEN → CLOSED (coordinators only; enforced by the handler). Throws NotFoundError or ConflictError. */
  close(id: string, actorId: string, reason: CloseReason, note: string | undefined, at: string): Promise<AssistanceRequest>;
}
