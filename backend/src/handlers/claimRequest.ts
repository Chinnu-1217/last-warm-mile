import { isVerifiedVolunteer, requireCaller } from '../lib/auth.js';
import { getRequestRepository } from '../lib/config.js';
import { HttpError, json, pathId, withErrors, type HttpEvent } from '../lib/http.js';
import { claimRequest, type ServiceDeps } from '../services/requestService.js';

/**
 * POST /requests/{id}/claim (verified volunteers).
 * 200 claimed · 401 not signed in · 403 not verified · 404 unknown · 409 someone else claimed it first.
 */
export function makeClaimRequestHandler(getDeps: () => Pick<ServiceDeps, 'repo' | 'now'>) {
  return withErrors(async (event: HttpEvent) => {
    const caller = requireCaller(event);
    if (!isVerifiedVolunteer(caller)) throw new HttpError(403, 'Only verified volunteers can claim requests');
    const request = await claimRequest(pathId(event), caller.sub, getDeps());
    return json(200, { request });
  });
}

export const handler = makeClaimRequestHandler(() => ({ repo: getRequestRepository() }));
