import { formatZodError, volunteerProfileSchema } from '../domain/validation.js';
import { isVerifiedVolunteer, requireCaller, type Caller } from '../lib/auth.js';
import { getVolunteerRepository } from '../lib/config.js';
import { HttpError, json, parseJsonBody, withErrors, type HttpEvent } from '../lib/http.js';
import type { Volunteer, VolunteerRepository } from '../repositories/volunteerRepository.js';

interface Deps {
  volunteers: VolunteerRepository;
  now?: () => Date;
}

/** What the frontend needs to know about the signed-in user. */
function me(caller: Caller, profile: Volunteer | null) {
  return {
    sub: caller.sub,
    groups: caller.groups,
    verified: isVerifiedVolunteer(caller),
    coordinator: caller.groups.includes('coordinators'),
    profile,
  };
}

/**
 * GET  /volunteers/me  → { sub, groups, verified, coordinator, profile | null }
 * PUT  /volunteers/me  body { name, active? } → creates/updates own profile
 * Authenticated (JWT authorizer). Volunteers can only read/write their own profile (id = JWT sub).
 */
export function makeVolunteersHandler(getDeps: () => Deps) {
  return withErrors(async (event: HttpEvent) => {
    const caller = requireCaller(event);
    const { volunteers, now = () => new Date() } = getDeps();
    const method = event.requestContext?.http?.method ?? 'GET';

    if (method === 'GET') return json(200, me(caller, await volunteers.get(caller.sub)));

    if (method === 'PUT') {
      const parsed = volunteerProfileSchema.safeParse(parseJsonBody(event));
      if (!parsed.success) throw new HttpError(400, 'Invalid profile', formatZodError(parsed.error));
      const existing = await volunteers.get(caller.sub);
      const at = now().toISOString();
      const profile: Volunteer = {
        ...(existing ?? {}),
        id: caller.sub,
        name: parsed.data.name,
        active: parsed.data.active,
        verified: isVerifiedVolunteer(caller),
        created_at: existing?.created_at ?? at,
        updated_at: at,
      };
      await volunteers.put(profile);
      return json(200, me(caller, profile));
    }
    throw new HttpError(405, 'Method not allowed');
  });
}

export const handler = makeVolunteersHandler(() => ({ volunteers: getVolunteerRepository() }));
