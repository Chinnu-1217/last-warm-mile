import { ConflictError, ForbiddenError, NotFoundError } from '../domain/errors.js';
import type { AssistanceRequest } from '../domain/types.js';

/** Shared by both adapters: why a deliver attempt was refused. */
export function explainDeliverFailure(id: string, volunteerId: string, current: AssistanceRequest | null): Error {
  if (!current) return new NotFoundError(`Request ${id} not found`);
  if (current.status === 'CLAIMED' && current.claimed_by !== volunteerId) return new ForbiddenError('Only the volunteer who claimed this request can mark it delivered');
  if (current.status === 'DELIVERED') return new ConflictError('Request is already delivered');
  return new ConflictError(`Request ${id} is ${current.status}; claim it before marking it delivered`);
}

export function explainReleaseFailure(id: string, actorId: string, asCoordinator: boolean, current: AssistanceRequest | null): Error {
  if (!current) return new NotFoundError(`Request ${id} not found`);
  if (current.status !== 'CLAIMED') return new ConflictError(`Request ${id} is ${current.status}; only CLAIMED requests can be released`);
  if (!asCoordinator && current.claimed_by !== actorId) return new ForbiddenError('Only the volunteer who claimed this request, or a coordinator, can release it');
  return new ConflictError(`Request ${id} changed while releasing; try again`);
}

export function explainCloseFailure(id: string, current: AssistanceRequest | null): Error {
  if (!current) return new NotFoundError(`Request ${id} not found`);
  return new ConflictError(`Request ${id} is ${current.status}; only OPEN requests can be closed (release a claim first)`);
}
