import { ConflictError, ForbiddenError, NotFoundError } from '../domain/errors.js';
import type { AssistanceRequest } from '../domain/types.js';

/** Shared by both adapters: why a deliver attempt was refused. */
export function explainDeliverFailure(id: string, volunteerId: string, current: AssistanceRequest | null): Error {
  if (!current) return new NotFoundError(`Request ${id} not found`);
  if (current.status === 'CLAIMED' && current.claimed_by !== volunteerId) return new ForbiddenError('Only the volunteer who claimed this request can mark it delivered');
  if (current.status === 'DELIVERED') return new ConflictError('Request is already delivered');
  return new ConflictError(`Request ${id} is ${current.status}; claim it before marking it delivered`);
}
