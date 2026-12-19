import { CognitoIdentityProviderClient } from '@aws-sdk/client-cognito-identity-provider';
import { isCoordinator, requireCaller } from '../lib/auth.js';
import { getVolunteerRepository } from '../lib/config.js';
import { HttpError, json, withErrors, type HttpEvent } from '../lib/http.js';
import { CognitoUserDirectory, DEV_DIRECTORY_SEED, MemoryUserDirectory, UnknownUserError, type UserDirectory } from '../repositories/userDirectory.js';
import type { VolunteerRepository } from '../repositories/volunteerRepository.js';

export interface CoordinatorDeps {
  directory: UserDirectory;
  volunteers: VolunteerRepository;
}

/** Looks up profile names a few at a time (a pilot pool is small; this keeps DynamoDB bursts modest). */
async function withNames<T extends { sub: string }>(users: T[], volunteers: VolunteerRepository): Promise<Array<T & { name: string | null }>> {
  const out: Array<T & { name: string | null }> = [];
  for (let i = 0; i < users.length; i += 25) {
    const chunk = users.slice(i, i + 25);
    const profiles = await Promise.all(chunk.map((u) => volunteers.get(u.sub)));
    chunk.forEach((u, j) => out.push({ ...u, name: profiles[j]?.name ?? null }));
  }
  return out;
}

/**
 * Coordinators only:
 *   GET  /coordinator/volunteers                  every account with verified/coordinator flags + profile name
 *   POST /coordinator/volunteers/{sub}/verify     add to the `volunteers` group
 *   POST /coordinator/volunteers/{sub}/unverify   remove from the `volunteers` group
 * The change reaches the person's token at their next token refresh (at most ~1 hour) or sign-in.
 */
export function makeCoordinatorVolunteersHandler(getDeps: () => CoordinatorDeps) {
  return withErrors(async (event: HttpEvent) => {
    const caller = requireCaller(event);
    if (!isCoordinator(caller)) throw new HttpError(403, 'Coordinators only');
    const deps = getDeps();
    const method = event.requestContext.http.method;
    const path = event.rawPath ?? '';

    if (method === 'GET') {
      const users = await deps.directory.list();
      const named = await withNames(users, deps.volunteers);
      named.sort((a, b) => Number(a.verified) - Number(b.verified) || (b.created_at ?? '').localeCompare(a.created_at ?? ''));
      return json(200, { volunteers: named });
    }

    const sub = event.pathParameters?.sub;
    if (!sub || !/^[\w-]{1,64}$/.test(sub)) throw new HttpError(400, 'Invalid user id');
    const verify = path.endsWith('/verify') ? true : path.endsWith('/unverify') ? false : null;
    if (method !== 'POST' || verify === null) throw new HttpError(404, 'Not found');
    try {
      const user = await deps.directory.setVerified(sub, verify);
      console.log(JSON.stringify({ msg: verify ? 'volunteer verified' : 'volunteer unverified', sub, by: caller.sub }));
      const [named] = await withNames([user], deps.volunteers);
      return json(200, { volunteer: named });
    } catch (err) {
      if (err instanceof UnknownUserError) throw new HttpError(404, 'User not found');
      throw err;
    }
  });
}

let directory: UserDirectory | undefined;
function getDirectory(): UserDirectory {
  if (directory) return directory;
  const pool = process.env.USER_POOL_ID;
  if (pool) directory = new CognitoUserDirectory(new CognitoIdentityProviderClient({}), pool);
  else if (process.env.AWS_LAMBDA_FUNCTION_NAME) throw new Error('USER_POOL_ID environment variable is required');
  else directory = new MemoryUserDirectory(DEV_DIRECTORY_SEED); // local dev only
  return directory;
}

export const handler = makeCoordinatorVolunteersHandler(() => ({ directory: getDirectory(), volunteers: getVolunteerRepository() }));
