import type { AssistanceRequest, RequestStatus } from '../domain/types.js';

/** Storage port for assistance requests. Handlers depend on this interface only. */
export interface RequestRepository {
  /** Inserts a new request. Throws if the id already exists. */
  create(request: AssistanceRequest): Promise<void>;
  get(id: string): Promise<AssistanceRequest | null>;
  /** Returns up to `max` requests with the given status (unordered; ranking happens in the service). */
  listByStatus(status: RequestStatus, max: number): Promise<AssistanceRequest[]>;
}
