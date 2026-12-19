import { HttpError, type HttpEvent } from './http.js';

export const GROUPS = { volunteers: 'volunteers', coordinators: 'coordinators' } as const;

export interface Caller {
  sub: string;
  groups: string[];
}

/**
 * HTTP API JWT authorizers pass Cognito claims as strings; `cognito:groups` arrives as "[a b]"
 * (or as an array in some tooling). Accept both.
 */
export function parseGroups(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String).filter(Boolean);
  if (typeof raw !== 'string') return [];
  return raw.replace(/^\[|\]$/g, '').split(/[\s,]+/).map((g) => g.trim()).filter(Boolean);
}

/** DEV ONLY: header identity, enabled exclusively by the local server and never inside Lambda. */
function devCaller(event: HttpEvent): Caller | null {
  if (process.env.LWM_DEV_AUTH !== 'true' || process.env.AWS_LAMBDA_FUNCTION_NAME) return null;
  const raw = event.headers?.['x-dev-user'];
  if (!raw) return null;
  const [sub, ...groups] = raw.split(',').map((s) => s.trim());
  return sub && /^[\w.-]{1,64}$/.test(sub) ? { sub, groups } : null;
}

/** The authenticated caller, from the API Gateway JWT authorizer (Cognito), or null if anonymous. */
export function getCaller(event: HttpEvent): Caller | null {
  const claims = (event.requestContext as { authorizer?: { jwt?: { claims?: Record<string, unknown> } } } | undefined)
    ?.authorizer?.jwt?.claims;
  if (claims && typeof claims.sub === 'string' && claims.sub) {
    return { sub: claims.sub, groups: parseGroups(claims['cognito:groups']) };
  }
  return devCaller(event);
}

export function requireCaller(event: HttpEvent): Caller {
  const caller = getCaller(event);
  if (!caller) throw new HttpError(401, 'Sign in required');
  return caller;
}

/**
 * Verified volunteer = member of the Cognito group `volunteers` (added by a coordinator after
 * verification) or a coordinator. DECISIONS D-026.
 */
export function isVerifiedVolunteer(caller: Caller): boolean {
  return caller.groups.includes(GROUPS.volunteers) || caller.groups.includes(GROUPS.coordinators);
}

/** Coordinator = member of the Cognito group `coordinators` (added only in the AWS console, never via the API). */
export function isCoordinator(caller: Caller): boolean {
  return caller.groups.includes(GROUPS.coordinators);
}
