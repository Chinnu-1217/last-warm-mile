import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ErrorBox, Spinner } from '../components/StatusMessage';
import { COGNITO, completeSignIn } from '../lib/cognito';
import { useIdentity } from '../lib/identity';

/** Cognito redirects here with ?code&state after sign-in; exchange the code (PKCE) for tokens. */
export default function AuthCallbackPage() {
  const { setSession } = useIdentity();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false); // StrictMode runs effects twice; the code is single-use.

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (!COGNITO) {
      setError('Sign-in is not configured for this site.');
      return;
    }
    completeSignIn(COGNITO, window.location.search)
      .then(({ session, returnTo }) => {
        setSession(session);
        navigate(returnTo, { replace: true });
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Sign-in failed'));
  }, [navigate, setSession]);

  if (error) {
    return (
      <section className="page page--form">
        <ErrorBox title="Could not sign you in">{error}</ErrorBox>
        <p><Link to="/">Back to home</Link></p>
      </section>
    );
  }
  return (
    <div className="page page--form">
      <Spinner label="Signing you in…" />
    </div>
  );
}
