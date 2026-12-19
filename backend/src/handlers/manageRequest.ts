import { closeSchema, formatZodError } from '../domain/validation.js';
import { isCoordinator, requireCaller } from '../lib/auth.js';
import { getRequestRepository } from '../lib/config.js';
import { HttpError, json, parseJsonBody, pathId, withErrors, type HttpEvent } from '../lib/http.js';
import { closeRequest, releaseRequest, type ServiceDeps } from '../services/requestService.js';

/**
 * POST /requests/{id}/release  (the claimer, or a coordinator) CLAIMED → OPEN.
 * POST /requests/{id}/close    (coordinators) OPEN → CLOSED, body {reason, note?}.
 * 200 · 400 invalid body · 401 not signed in · 403 not allowed · 404 unknown · 409 wrong status.
 */
export function makeManageRequestHandler(getDeps: () => Pick<ServiceDeps, 'repo' | 'now'>) {
  return withErrors(async (event: HttpEvent) => {
    const caller = requireCaller(event);
    const id = pathId(event);
    const path = event.rawPath ?? '';
    if (path.endsWith('/release')) {
      const request = await releaseRequest(id, caller.sub, isCoordinator(caller), getDeps());
      console.log(JSON.stringify({ msg: 'request released', id, by: caller.sub, coordinator: isCoordinator(caller) }));
      return json(200, { request });
    }
    if (path.endsWith('/close')) {
      if (!isCoordinator(caller)) throw new HttpError(403, 'Only coordinators can close requests');
      const parsed = closeSchema.safeParse(parseJsonBody(event));
      if (!parsed.success) throw new HttpError(400, 'Invalid close', formatZodError(parsed.error));
      const request = await closeRequest(id, caller.sub, parsed.data.reason, parsed.data.note, getDeps());
      console.log(JSON.stringify({ msg: 'request closed', id, by: caller.sub, reason: parsed.data.reason }));
      return json(200, { request });
    }
    throw new HttpError(404, 'Not found');
  });
}

export const handler = makeManageRequestHandler(() => ({ repo: getRequestRepository() }));
