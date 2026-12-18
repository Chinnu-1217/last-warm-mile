import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ErrorBox, Spinner } from '../components/StatusMessage';
import { ApiError, getMe, saveProfile, type Me } from '../lib/api';
import { COGNITO_ENABLED, useIdentity } from '../lib/identity';

/** The signed-in volunteer's own profile and verification status. */
export default function ProfilePage() {
  const { identity, signIn } = useIdentity();
  const [me, setMe] = useState<Me | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    if (!identity) return;
    setError(null);
    try {
      const data = await getMe();
      setMe(data);
      setName(data.profile?.name ?? '');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load your profile');
    }
  }, [identity]);

  useEffect(() => {
    setMe(null);
    void load();
  }, [load]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      setMe(await saveProfile({ name: name.trim() }));
      setSaved(true);
    } catch (err) {
      setError(err instanceof ApiError ? [err.message, ...err.details].join(' · ') : 'Could not save');
    } finally {
      setSaving(false);
    }
  }

  if (!identity) {
    return (
      <section className="card">
        <h1>Volunteer profile</h1>
        <p className="muted">Sign in to set up your volunteer profile.</p>
        {COGNITO_ENABLED ? <button className="btn btn-primary" onClick={() => void signIn('/profile')}>Volunteer sign in</button> : null}
      </section>
    );
  }

  return (
    <section>
      <h1>Volunteer profile</h1>
      {error ? <ErrorBox title="Something went wrong" onRetry={() => void load()}>{error}</ErrorBox> : null}
      {!me && !error ? <Spinner label="Loading your profile…" /> : null}
      {me ? (
        <div className="card">
          <p>
            Status:{' '}
            {me.verified ? (
              <strong className="ok">✓ Verified volunteer{me.coordinator ? ' · coordinator' : ''}</strong>
            ) : (
              <strong>Waiting for a coordinator to verify you</strong>
            )}
          </p>
          {!me.verified ? (
            <p className="muted small">
              You can browse requests now. A coordinator from your NGO/NSS unit verifies volunteers before they can claim
              and see exact locations. After you are verified, sign out and in again to refresh your access.
            </p>
          ) : null}
          <form onSubmit={(e) => void submit(e)}>
            <label className="label" htmlFor="vol-name">Display name (shown to coordinators only)</label>
            <input id="vol-name" value={name} minLength={2} maxLength={60} required onChange={(e) => setName(e.target.value)} />
            <button className="btn btn-primary btn-block" disabled={saving || name.trim().length < 2}>
              {saving ? 'Saving…' : me.profile ? 'Save profile' : 'Create profile'}
            </button>
            {saved ? <p className="ok small">Saved.</p> : null}
          </form>
        </div>
      ) : null}
    </section>
  );
}
