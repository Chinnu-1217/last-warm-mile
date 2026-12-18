import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSignInUrl, codeChallenge, completeSignIn, decodeJwt, readConfig, refreshSession, sessionUser, signOutUrl, type CognitoConfig } from './cognito';

class MemStorage implements Storage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.get(k) ?? null; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string) { this.m.delete(k); }
  setItem(k: string, v: string) { this.m.set(k, v); }
}

const cfg: CognitoConfig = { domain: 'https://lwm-1.auth.ap-south-1.amazoncognito.com', clientId: 'client123', redirectUri: 'http://localhost:5173/auth/callback', logoutUri: 'http://localhost:5173/' };
const b64u = (o: object) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const jwt = (payload: object) => `${b64u({ alg: 'none' })}.${b64u(payload)}.sig`;

function tokenResponse(extra: object = {}) {
  return new Response(JSON.stringify({ access_token: jwt({ sub: 'u1', 'cognito:groups': ['volunteers'] }), id_token: jwt({ sub: 'u1', email: 'a@example.org' }), refresh_token: 'r1', expires_in: 3600, ...extra }), { status: 200 });
}

describe('readConfig', () => {
  it('is null unless both domain and client id are set', () => {
    expect(readConfig({}, 'http://x')).toBeNull();
    expect(readConfig({ VITE_COGNITO_DOMAIN: cfg.domain }, 'http://x')).toBeNull();
  });
  it('rejects non-https domains and derives default redirect URIs', () => {
    expect(readConfig({ VITE_COGNITO_DOMAIN: 'http://evil', VITE_COGNITO_CLIENT_ID: 'c' }, 'http://x')).toBeNull();
    expect(readConfig({ VITE_COGNITO_DOMAIN: `${cfg.domain}/`, VITE_COGNITO_CLIENT_ID: 'c' }, 'https://app.example')).toEqual({
      domain: cfg.domain, clientId: 'c', redirectUri: 'https://app.example/auth/callback', logoutUri: 'https://app.example/',
    });
  });
});

describe('PKCE', () => {
  it('computes the RFC 7636 S256 challenge (appendix B vector)', async () => {
    expect(await codeChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });
});

describe('sign-in flow', () => {
  let storage: MemStorage;
  beforeEach(() => { storage = new MemStorage(); });

  async function startAndGetState() {
    const url = new URL(await buildSignInUrl(cfg, '/my-claims', storage));
    expect(url.origin + url.pathname).toBe(`${cfg.domain}/oauth2/authorize`);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('client_id')).toBe('client123');
    expect(url.searchParams.get('redirect_uri')).toBe(cfg.redirectUri);
    return url.searchParams.get('state')!;
  }

  it('exchanges the code with the verifier and stores the session', async () => {
    const state = await startAndGetState();
    const fetchImpl = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => tokenResponse());
    const { session, returnTo } = await completeSignIn(cfg, `?code=abc&state=${state}`, { fetchImpl: fetchImpl as unknown as typeof fetch, storage, now: () => 1000 });
    expect(returnTo).toBe('/my-claims');
    expect(session.expiresAt).toBe(1000 + 3600_000);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe(`${cfg.domain}/oauth2/token`);
    const form = new URLSearchParams(init!.body as string);
    expect(form.get('grant_type')).toBe('authorization_code');
    expect(form.get('code')).toBe('abc');
    expect(form.get('code_verifier')?.length).toBeGreaterThanOrEqual(43);
    expect(storage.getItem('lwm-session')).toContain('accessToken');
    expect(sessionUser(session)).toEqual({ sub: 'u1', email: 'a@example.org', groups: ['volunteers'] });
  });

  it('rejects a mismatched state and makes the pending state single-use', async () => {
    await startAndGetState();
    const fetchImpl = vi.fn();
    await expect(completeSignIn(cfg, '?code=abc&state=wrong', { fetchImpl, storage })).rejects.toThrow(/invalid or expired/);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(storage.getItem('lwm-oauth-pending')).toBeNull();
  });

  it('surfaces an error returned by Cognito', async () => {
    await expect(completeSignIn(cfg, '?error=access_denied', { storage })).rejects.toThrow(/access_denied/);
  });

  it('fails cleanly when the token endpoint errors', async () => {
    const state = await startAndGetState();
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 }));
    await expect(completeSignIn(cfg, `?code=abc&state=${state}`, { fetchImpl: fetchImpl as unknown as typeof fetch, storage })).rejects.toThrow(/invalid_grant/);
    expect(storage.getItem('lwm-session')).toBeNull();
  });
});

describe('refreshSession', () => {
  const old = { accessToken: 'a', idToken: 'i', refreshToken: 'r1', expiresAt: 0 };
  it('keeps the refresh token when Cognito does not rotate it', async () => {
    const storage = new MemStorage();
    const fetchImpl = vi.fn(async () => tokenResponse({ refresh_token: undefined }));
    const next = await refreshSession(cfg, old, { fetchImpl: fetchImpl as unknown as typeof fetch, storage, now: () => 0 });
    expect(next?.refreshToken).toBe('r1');
  });
  it('clears the session when refresh fails', async () => {
    const storage = new MemStorage();
    storage.setItem('lwm-session', JSON.stringify(old));
    const fetchImpl = vi.fn(async () => new Response('{}', { status: 400 }));
    expect(await refreshSession(cfg, old, { fetchImpl: fetchImpl as unknown as typeof fetch, storage })).toBeNull();
    expect(storage.getItem('lwm-session')).toBeNull();
  });
});

describe('helpers', () => {
  it('decodeJwt tolerates garbage', () => {
    expect(decodeJwt('nope')).toEqual({});
    expect(decodeJwt('a.%%%.c')).toEqual({});
  });
  it('signOutUrl targets /logout with client_id and logout_uri', () => {
    const u = new URL(signOutUrl(cfg));
    expect(u.pathname).toBe('/logout');
    expect(u.searchParams.get('logout_uri')).toBe(cfg.logoutUri);
  });
});
