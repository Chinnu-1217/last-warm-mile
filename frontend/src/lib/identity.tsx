import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { COGNITO, buildSignInUrl, loadSession, refreshSession, saveSession, sessionUser, signOutUrl, type Session } from './cognito';

/**
 * Who is signed in.
 *  - Real: Amazon Cognito session (when VITE_COGNITO_DOMAIN + VITE_COGNITO_CLIENT_ID are set). The API
 *    receives `Authorization: Bearer <access token>` and API Gateway verifies it.
 *  - DEV ONLY (`npm run dev`): a simulated identity picker, sent as the `x-dev-user` header that only the
 *    local API server honours (LWM_DEV_AUTH). Never present in production builds.
 * A Cognito session always wins over a DEV identity.
 */
export interface Identity { sub: string; label: string; groups: string[]; source: 'cognito' | 'dev' }

export const DEV_IDENTITIES: Identity[] = [
  { sub: 'vol-asha', label: 'Asha (verified volunteer)', groups: ['volunteers'], source: 'dev' },
  { sub: 'vol-ravi', label: 'Ravi (verified volunteer)', groups: ['volunteers'], source: 'dev' },
  { sub: 'new-user', label: 'New user (not verified)', groups: [], source: 'dev' },
  { sub: 'coord-meera', label: 'Meera (coordinator)', groups: ['coordinators'], source: 'dev' },
];

export const DEV_AUTH_ENABLED = import.meta.env.DEV;
export const COGNITO_ENABLED = COGNITO !== null;
const DEV_KEY = 'lwm-dev-identity';
const REFRESH_MARGIN_MS = 60_000;

// Module state read by api.ts on every request.
let session: Session | null = COGNITO ? loadSession() : null;
let devIdentity: Identity | null = loadDev();
let refreshing: Promise<Session | null> | null = null;

function loadDev(): Identity | null {
  if (!DEV_AUTH_ENABLED) return null;
  const sub = localStorage.getItem(DEV_KEY);
  return DEV_IDENTITIES.find((i) => i.sub === sub) ?? null;
}

function cognitoIdentity(s: Session | null): Identity | null {
  if (!s) return null;
  const u = sessionUser(s);
  return u.sub ? { sub: u.sub, label: u.email ?? 'Signed in', groups: u.groups, source: 'cognito' } : null;
}

function resolve(): Identity | null {
  return cognitoIdentity(session) ?? (DEV_AUTH_ENABLED ? devIdentity : null);
}

/** Headers proving who the caller is. Refreshes the Cognito access token shortly before it expires. */
export async function authHeaders(): Promise<Record<string, string>> {
  if (COGNITO && session) {
    if (session.expiresAt - Date.now() < REFRESH_MARGIN_MS) {
      refreshing ??= refreshSession(COGNITO, session).finally(() => (refreshing = null));
      session = await refreshing;
      notify();
    }
    if (session) return { authorization: `Bearer ${session.accessToken}` };
  }
  if (DEV_AUTH_ENABLED && devIdentity) return { 'x-dev-user': [devIdentity.sub, ...devIdentity.groups].join(',') };
  return {};
}

export function isSignedIn(): boolean {
  return resolve() !== null;
}

// Lets the provider re-render when the token refresh above changes the session.
let listener: (() => void) | null = null;
function notify() {
  listener?.();
}

interface Ctx {
  identity: Identity | null;
  setDevIdentity: (i: Identity | null) => void;
  setSession: (s: Session | null) => void;
  signIn: (returnTo?: string) => Promise<void>;
  signOut: () => void;
}

const IdentityContext = createContext<Ctx>({ identity: null, setDevIdentity: () => {}, setSession: () => {}, signIn: async () => {}, signOut: () => {} });

export function IdentityProvider({ children }: { children: ReactNode }) {
  const [identity, setIdentity] = useState<Identity | null>(resolve);
  useEffect(() => {
    listener = () => setIdentity(resolve());
    return () => {
      listener = null;
    };
  }, []);

  const setDevIdentity = useCallback((i: Identity | null) => {
    devIdentity = i;
    if (i) localStorage.setItem(DEV_KEY, i.sub);
    else localStorage.removeItem(DEV_KEY);
    setIdentity(resolve());
  }, []);

  const setSession = useCallback((s: Session | null) => {
    session = s;
    saveSession(s);
    setIdentity(resolve());
  }, []);

  const signIn = useCallback(async (returnTo = '/requests') => {
    if (!COGNITO) return;
    window.location.assign(await buildSignInUrl(COGNITO, returnTo));
  }, []);

  const signOut = useCallback(() => {
    const hadCognito = Boolean(session);
    session = null;
    saveSession(null);
    setIdentity(resolve());
    if (COGNITO && hadCognito) window.location.assign(signOutUrl(COGNITO));
  }, []);

  return <IdentityContext.Provider value={{ identity, setDevIdentity, setSession, signIn, signOut }}>{children}</IdentityContext.Provider>;
}

export const useIdentity = () => useContext(IdentityContext);
export const isVerified = (i: Identity | null) => Boolean(i && (i.groups.includes('volunteers') || i.groups.includes('coordinators')));
