import { formatZodError, listRequestsQuerySchema } from '../domain/validation.js';
import { getRequestRepository } from '../lib/config.js';
import { HttpError, json, withErrors, type HttpEvent } from '../lib/http.js';
import { listRankedRequests, type ServiceDeps } from '../services/requestService.js';

/**
 * GET /requests?status=OPEN&lat=..&lon=..&limit=..
 * Returns requests ranked by freshly recomputed priority score.
 * Until Cognito is wired (Phase 3), callers are anonymous → locations are approximate (~1 km).
 */
export function makeListRequestsHandler(getDeps: () => Pick<ServiceDeps, 'repo' | 'now'>) {
  return withErrors(async (event: HttpEvent) => {
    const parsed = listRequestsQuerySchema.safeParse(event.queryStringParameters ?? {});
    if (!parsed.success) throw new HttpError(400, 'Invalid query', formatZodError(parsed.error));
    const { status, lat, lon, limit } = parsed.data;
    if ((lat === undefined) !== (lon === undefined)) throw new HttpError(400, 'Invalid query', ['lat and lon must be given together']);

    const claims = (event.requestContext as { authorizer?: { jwt?: { claims?: Record<string, unknown> } } }).authorizer?.jwt?.claims;
    const requests = await listRankedRequests(
      { status, limit, origin: lat !== undefined && lon !== undefined ? { lat, lon } : undefined, exactLocation: Boolean(claims?.sub) },
      getDeps(),
    );
    return json(200, { requests, generated_at: new Date().toISOString() });
  });
}

export const handler = makeListRequestsHandler(() => ({ repo: getRequestRepository() }));
