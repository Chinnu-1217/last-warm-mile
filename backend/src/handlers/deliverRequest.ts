import { deliverSchema, formatZodError } from '../domain/validation.js';
import { requireCaller } from '../lib/auth.js';
import { getRequestRepository } from '../lib/config.js';
import { HttpError, json, parseJsonBody, pathId, withErrors, type HttpEvent } from '../lib/http.js';
import { deliverRequest, type ServiceDeps } from '../services/requestService.js';

/**
 * POST /requests/{id}/deliver  body {note?: string ≤ 300} (body optional).
 * 200 delivered · 401 not signed in · 403 claimed by someone else · 404 unknown · 409 not CLAIMED.
 */
export function makeDeliverRequestHandler(getDeps: () => Pick<ServiceDeps, 'repo' | 'now'>) {
  return withErrors(async (event: HttpEvent) => {
    const caller = requireCaller(event);
    const id = pathId(event);
    const parsed = deliverSchema.safeParse(event.body ? parseJsonBody(event) : {});
    if (!parsed.success) throw new HttpError(400, 'Invalid delivery', formatZodError(parsed.error));
    const request = await deliverRequest(id, caller.sub, parsed.data.note, getDeps());
    return json(200, { request });
  });
}

export const handler = makeDeliverRequestHandler(() => ({ repo: getRequestRepository() }));
