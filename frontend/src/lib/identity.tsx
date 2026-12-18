import { createContext, useContext, useState, type ReactNode } from 'react';

/**
 * Who is signed in. Phase 3.1: DEV-ONLY identity picker, sent as the `x-dev-user` header that only the
 * local API server honours. Production builds have no identity until Cognito sign-in lands (Phase 3.2).
 */
export interface Identity { sub: string; label: string; groups: string[] }

export const DEV_IDENTITIES: Identity[] = [
  { sub: 'vol-asha', label: 'Asha (verified volunteer)', groups: ['volunteers'] },
  { sub: 'vol-ravi', label: 'Ravi (verified volunteer)', groups: ['volunteers'] },
  { sub: 'new-user', label: 'New user (not verified)', groups: [] },
];

export const DEV_AUTH_ENABLED = import.meta.env.DEV;
const KEY = 'lwm-dev-identity';

let current: Identity | null = null;
/** Read by api.ts on every request. */
export function currentIdentity(): Identity | null {
  return DEV_AUTH_ENABLED ? current : null;
}

function load(): Identity | null {
  if (!DEV_AUTH_ENABLED) return null;
  const sub = localStorage.getItem(KEY);
  return DEV_IDENTITIES.find((i) => i.sub === sub) ?? null;
}

const Ctx = createContext<{ identity: Identity | null; setIdentity: (i: Identity | null) => void }>({ identity: null, setIdentity: () => {} });

export function IdentityProvider({ children }: { children: ReactNode }) {
  const [identity, setState] = useState<Identity | null>(() => (current = load()));
  const setIdentity = (i: Identity | null) => {
    current = i;
    if (i) localStorage.setItem(KEY, i.sub);
    else localStorage.removeItem(KEY);
    setState(i);
  };
  return <Ctx.Provider value={{ identity, setIdentity }}>{children}</Ctx.Provider>;
}

export const useIdentity = () => useContext(Ctx);
export const isVerified = (i: Identity | null) => Boolean(i && (i.groups.includes('volunteers') || i.groups.includes('coordinators')));
