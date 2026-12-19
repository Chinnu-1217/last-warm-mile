import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Icon from '../components/Icon';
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
      <div className="page page--form">
        <section className="card gate">
          <span className="gate-icon"><Icon name="user" /></span>
          <h1>Volunteer profile</h1>
          <p className="muted">Sign in to set up your volunteer profile.</p>
          {COGNITO_ENABLED ? <button className="btn btn-primary" onClick={() => void signIn('/profile')}><Icon name="hand-heart" /> Volunteer sign in</button> : null}
        </section>
      </div>
    );
  }

  return (
    <div className="page page--form">
      <h1>Volunteer profile</h1>
      <p className="lead small">Your name is shown to coordinators only, never to the public.</p>
      {error ? <ErrorBox title="Something went wrong" onRetry={() => void load()}>{error}</ErrorBox> : null}
      {!me && !error ? <Spinner label="Loading your profile…" /> : null}
      {me ? (
        <div className="card" style={{ marginTop: '1.25rem' }}>
          <div className="status-line">
            <span className="muted">Status</span>
            {me.verified ? (
              <strong className="status-pill verified"><Icon name="shield-check" /> Verified volunteer{me.coordinator ? ' · coordinator' : ''}</strong>
            ) : (
              <strong className="status-pill pending"><Icon name="hourglass" /> Waiting for a coordinator to verify you</strong>
            )}
          </div>
          {!me.verified ? (
            <p className="muted small">
              You can browse requests now. A coordinator from your NGO/NSS unit verifies volunteers before they can claim
              and see exact locations. After you are verified, sign out and in again to refresh your access.
            </p>
          ) : (
            <p className="muted small">You can claim requests, see exact locations of what you claim and record supply pickups.</p>
          )}
          <form onSubmit={(e) => void submit(e)}>
            <label className="label" htmlFor="vol-name">Display name (shown to coordinators only)</label>
            <input id="vol-name" value={name} minLength={2} maxLength={60} required onChange={(e) => setName(e.target.value)} />
            <button className="btn btn-primary btn-block" disabled={saving || name.trim().length < 2}>
              {saving ? 'Saving…' : me.profile ? 'Save profile' : 'Create profile'}
            </button>
            {saved ? <p className="ok small" role="status"><Icon name="check" /> Saved.</p> : null}
          </form>
        </div>
      ) : null}
    </div>
  );
}
