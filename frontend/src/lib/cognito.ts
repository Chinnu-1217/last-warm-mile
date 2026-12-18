/**
 * Amazon Cognito sign-in for volunteers and coordinators: OAuth 2.0 authorization code + PKCE against the
 * user pool's managed login (hosted UI) endpoints. No client secret and no AWS credentials in the browser:
 * the SPA only ever holds the user's own short-lived tokens. API Gateway's JWT authorizer verifies them.
 *
 * Tokens live in sessionStorage (cleared when the tab closes). See DECISIONS D-030.
 */

export interface CognitoConfig {
  domain: string; // e.g. https://last-warm-mile-123456789012.auth.ap-south-1.amazoncognito.com
  clientId: string;
  redirectUri: string; // must be in the app client's CallbackURLs
  logoutUri: string; // must be in the app client's LogoutURLs
}

export interface Session {
  accessToken: string;
  idToken: string;
  refreshToken?: string;
  expiresAt: number; // epoch ms
}

export interface SessionUser {
  sub: string;
  email?: string;
  groups: string[];
}

const SESSION_KEY = 'lwm-session';
const PENDING_KEY = 'lwm-oauth-pending';

export function readConfig(env: Record<string, string | undefined> = import.meta.env, origin = globalThis.location?.origin ?? ''): CognitoConfig | null {
  const domain = env.VITE_COGNITO_DOMAIN?.trim().replace(/\/$/, '');
  const clientId = env.VITE_COGNITO_CLIENT_ID?.trim();
  if (!domain || !clientId) return null;
  if (!/^https:\/\/[a-z0-9.-]+$/i.test(domain)) return null;
  return {
    domain,
    clientId,
    redirectUri: env.VITE_COGNITO_REDIRECT_URI?.trim() || `${origin}/auth/callback`,
    logoutUri: env.VITE_COGNITO_LOGOUT_URI?.trim() || `${origin}/`,
  };
}

export const COGNITO = readConfig();

// ------------------------------------------------------------------ PKCE helpers

function base64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function randomString(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return base64url(bytes);
}

/** RFC 7636 S256 code challenge. */
export async function codeChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64url(new Uint8Array(digest));
}

// ------------------------------------------------------------------ token payload (display only)

/** Decode a JWT payload WITHOUT verifying it. Only used to show who is signed in; the API verifies tokens. */
export function decodeJwt(token: string): Record<string, unknown> {
  const part = token.split('.')[1];
  if (!part) return {};
  try {
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
    const bin = atob(b64);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export function sessionUser(session: Session): SessionUser {
  const id = decodeJwt(session.idToken);
  const access = decodeJwt(session.accessToken);
  const groups = (access['cognito:groups'] ?? id['cognito:groups']) as unknown;
  return {
    sub: String(access.sub ?? id.sub ?? ''),
    email: typeof id.email === 'string' ? id.email : undefined,
    groups: Array.isArray(groups) ? groups.map(String) : [],
  };
}

// ------------------------------------------------------------------ storage

export function loadSession(storage: Storage = sessionStorage): Session | null {
  try {
    const raw = storage.getItem(SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Session;
    return s.accessToken && s.idToken && typeof s.expiresAt === 'number' ? s : null;
  } catch {
    return null;
  }
}

export function saveSession(session: Session | null, storage: Storage = sessionStorage): void {
  if (session) storage.setItem(SESSION_KEY, JSON.stringify(session));
  else storage.removeItem(SESSION_KEY);
}

// ------------------------------------------------------------------ flows

/** Build the authorize URL and remember state + verifier for the callback. */
export async function buildSignInUrl(cfg: CognitoConfig, returnTo = '/requests', storage: Storage = sessionStorage): Promise<string> {
  const state = randomString(16);
  const verifier = randomString(48);
  storage.setItem(PENDING_KEY, JSON.stringify({ state, verifier, returnTo }));
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: cfg.clientId,
    redirect_uri: cfg.redirectUri,
    scope: 'openid email profile',
    state,
    code_challenge_method: 'S256',
    code_challenge: await codeChallenge(verifier),
  });
  return `${cfg.domain}/oauth2/authorize?${q}`;
}

interface TokenResponse {
  access_token: string;
  id_token: string;
  refresh_token?: string;
  expires_in: number;
}

async function postToken(cfg: CognitoConfig, form: Record<string, string>, fetchImpl: typeof fetch): Promise<TokenResponse> {
  const res = await fetchImpl(`${cfg.domain}/oauth2/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form).toString(),
  });
  const body = (await res.json().catch(() => ({}))) as Partial<TokenResponse> & { error?: string };
  if (!res.ok || !body.access_token || !body.id_token || typeof body.expires_in !== 'number') {
    throw new Error(body.error ? `Sign-in failed (${body.error})` : `Sign-in failed (${res.status})`);
  }
  return body as TokenResponse;
}

function toSession(t: TokenResponse, now: number, previousRefresh?: string): Session {
  return { accessToken: t.access_token, idToken: t.id_token, refreshToken: t.refresh_token ?? previousRefresh, expiresAt: now + t.expires_in * 1000 };
}

/** Handle /auth/callback?code&state. Returns the session and where to go next. */
export async function completeSignIn(
  cfg: CognitoConfig,
  search: string,
  opts: { fetchImpl?: typeof fetch; storage?: Storage; now?: () => number } = {},
): Promise<{ session: Session; returnTo: string }> {
  const { fetchImpl = fetch, storage = sessionStorage, now = Date.now } = opts;
  const params = new URLSearchParams(search);
  const error = params.get('error');
  if (error) throw new Error(params.get('error_description') || `Sign-in was cancelled (${error})`);

  const raw = storage.getItem(PENDING_KEY);
  storage.removeItem(PENDING_KEY); // single use
  const pending = raw ? (JSON.parse(raw) as { state: string; verifier: string; returnTo: string }) : null;
  const code = params.get('code');
  if (!pending || !code || params.get('state') !== pending.state) {
    throw new Error('Sign-in link is invalid or expired. Please try again.');
  }
  const tokens = await postToken(
    cfg,
    { grant_type: 'authorization_code', client_id: cfg.clientId, code, redirect_uri: cfg.redirectUri, code_verifier: pending.verifier },
    fetchImpl,
  );
  const session = toSession(tokens, now());
  saveSession(session, storage);
  const returnTo = pending.returnTo.startsWith('/') && !pending.returnTo.startsWith('//') ? pending.returnTo : '/';
  return { session, returnTo };
}

/** Exchange the refresh token for fresh access/id tokens. Clears the session if refresh fails. */
export async function refreshSession(
  cfg: CognitoConfig,
  session: Session,
  opts: { fetchImpl?: typeof fetch; storage?: Storage; now?: () => number } = {},
): Promise<Session | null> {
  const { fetchImpl = fetch, storage = sessionStorage, now = Date.now } = opts;
  if (!session.refreshToken) {
    saveSession(null, storage);
    return null;
  }
  try {
    const tokens = await postToken(cfg, { grant_type: 'refresh_token', client_id: cfg.clientId, refresh_token: session.refreshToken }, fetchImpl);
    const next = toSession(tokens, now(), session.refreshToken);
    saveSession(next, storage);
    return next;
  } catch {
    saveSession(null, storage);
    return null;
  }
}

export function signOutUrl(cfg: CognitoConfig): string {
  return `${cfg.domain}/logout?${new URLSearchParams({ client_id: cfg.clientId, logout_uri: cfg.logoutUri })}`;
}
