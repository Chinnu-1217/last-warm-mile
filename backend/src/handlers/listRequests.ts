import { formatZodError, listRequestsQuerySchema } from '../domain/validation.js';
import { getCaller, isVerifiedVolunteer } from '../lib/auth.js';
import { getRequestRepository } from '../lib/config.js';
import { HttpError, json, withErrors, type HttpEvent } from '../lib/http.js';
import { listRankedRequests, type ServiceDeps } from '../services/requestService.js';

/**
 * GET /requests?status=OPEN&lat=..&lon=..&limit=..
 * Returns requests ranked by freshly recomputed priority score.
 * Public route: anonymous → approximate locations (~1 km), no report text.
 * GET /volunteer/requests (JWT authorizer): exact locations ONLY for verified volunteers/coordinators
 * (Cognito group). A signed-in but unverified user (self sign-up) still gets approximate data.
 */
export function makeListRequestsHandler(getDeps: () => Pick<ServiceDeps, 'repo' | 'now'>) {
  return withErrors(async (event: HttpEvent) => {
    const parsed = listRequestsQuerySchema.safeParse(event.queryStringParameters ?? {});
    if (!parsed.success) throw new HttpError(400, 'Invalid query', formatZodError(parsed.error));
    const { status, lat, lon, limit, mine } = parsed.data;
    if ((lat === undefined) !== (lon === undefined)) throw new HttpError(400, 'Invalid query', ['lat and lon must be given together']);

    const caller = getCaller(event);
    if (mine && !caller) throw new HttpError(401, 'Sign in required');
    const requests = await listRankedRequests(
      {
        status,
        limit,
        origin: lat !== undefined && lon !== undefined ? { lat, lon } : undefined,
        exactLocation: caller !== null && isVerifiedVolunteer(caller),
        claimedBy: mine ? caller!.sub : undefined,
      },
      getDeps(),
    );
    return json(200, { requests, generated_at: new Date().toISOString() });
  });
}

export const handler = makeListRequestsHandler(() => ({ repo: getRequestRepository() }));
