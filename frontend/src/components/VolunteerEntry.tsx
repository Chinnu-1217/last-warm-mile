import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { COGNITO_ENABLED, useIdentity } from '../lib/identity';
import Icon from './Icon';

/**
 * The single "volunteer entry" used by the home page, the navbar and the /requests sign-in gate.
 * Signed-in users (or local dev without Cognito) go straight to the queue; guests start the existing Cognito
 * hosted sign-in (PKCE) and come back to `returnTo`. Repeated clicks are ignored while redirecting.
 */
export function useVolunteerEntry(returnTo = '/requests') {
  const { identity, signIn } = useIdentity();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const enter = useCallback(async () => {
    if (identity || !COGNITO_ENABLED) {
      navigate(returnTo);
      return;
    }
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await signIn(returnTo); // navigates away on success
    } catch (err) {
      setBusy(false);
      setError(err instanceof Error && err.message ? `Could not start sign-in: ${err.message}` : 'Could not start sign-in. Please try again.');
    }
  }, [busy, identity, navigate, returnTo, signIn]);

  const label = identity ? 'Find requests' : COGNITO_ENABLED ? 'Volunteer sign in' : 'Volunteer view';
  return { enter, busy, error, label, signedIn: Boolean(identity) };
}

export default function VolunteerEntry({ className = 'btn btn-ghost', returnTo, icon = true, label: override }: { className?: string; returnTo?: string; icon?: boolean; label?: string }) {
  const { enter, busy, error, label } = useVolunteerEntry(returnTo);
  return (
    <>
      <button type="button" className={className} onClick={() => void enter()} disabled={busy} aria-busy={busy || undefined}>
        {icon ? <Icon name="hand-heart" /> : null}
        {busy ? 'Opening sign-in…' : (override ?? label)}
      </button>
      {error ? <p className="field-error" role="alert">{error}</p> : null}
    </>
  );
}
