import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import RequestCard from '../components/RequestCard';
import { ErrorBox, Spinner } from '../components/StatusMessage';
import { ApiError, claimRequest, listRequests } from '../lib/api';
import { isVerified, useIdentity } from '../lib/identity';
import type { RankedRequest } from '../lib/types';
import { useGeolocation } from '../lib/useGeolocation';

const RequestMap = lazy(() => import('../components/map/RequestMap'));

const REFRESH_MS = 60_000;

export default function RequestsPage() {
  const geo = useGeolocation();
  const [requests, setRequests] = useState<RankedRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const { identity } = useIdentity();
  const [claiming, setClaiming] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string; link?: boolean } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listRequests({ status: 'OPEN', ...(geo.coords ?? {}) });
      setRequests(data.requests);
      setUpdatedAt(new Date());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load requests.');
    } finally {
      setLoading(false);
    }
  }, [geo.coords, identity]);

  async function onClaim(id: string) {
    setClaiming(id);
    setNotice(null);
    try {
      await claimRequest(id);
      setNotice({ kind: 'ok', text: 'Claimed. It is now in My claims. Please go as soon as you can.', link: true });
    } catch (err) {
      const e = err instanceof ApiError ? err : new ApiError(0, 'Could not claim');
      setNotice({
        kind: 'error',
        text: e.status === 409 ? 'Another volunteer claimed this request just before you. Pick another one.' : e.message,
      });
    } finally {
      setClaiming(null);
      void load();
    }
  }

  const claimButton = (id: string) => {
    if (!identity) return <span className="muted small">Sign in as a volunteer to claim</span>;
    if (!isVerified(identity)) return <span className="muted small">Your account is waiting for verification by a coordinator</span>;
    return (
      <button className="btn btn-primary" onClick={() => void onClaim(id)} disabled={claiming !== null}>
        {claiming === id ? 'Claiming…' : 'Claim this request'}
      </button>
    );
  };

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  return (
    <section>
      <div className="page-head">
        <div>
          <h1>Open requests, most urgent first</h1>
          <p className="muted small">
            Ranked by cold, number of people, waiting time and independent reports. Updates every minute.
            {updatedAt ? ` Last updated ${updatedAt.toLocaleTimeString()}.` : ''}
          </p>
        </div>
        <div className="row">
          <button className="btn btn-ghost" onClick={geo.locate} disabled={geo.status === 'locating'}>
            {geo.coords ? '📍 Distances on' : '📍 Show distances'}
          </button>
          <button className="btn btn-ghost" onClick={() => void load()} disabled={loading}>↻ Refresh</button>
        </div>
      </div>
      {geo.error ? <p className="field-error">{geo.error}</p> : null}
      {notice ? (
        <div className={notice.kind === 'ok' ? 'ok-box' : 'error-box'} role="status">
          {notice.text} {notice.link ? <Link to="/my-claims">Go to My claims →</Link> : null}
        </div>
      ) : null}

      {loading && requests === null ? <Spinner label="Loading requests…" /> : null}
      {error ? <ErrorBox title="Could not load requests" onRetry={() => void load()}>{error}</ErrorBox> : null}
      {requests && requests.length === 0 && !error ? (
        <div className="card empty">No open requests right now. 🎉</div>
      ) : null}
      {requests && requests.length > 0 ? (
        <Suspense fallback={<Spinner label="Loading map…" />}>
          <RequestMap requests={requests} origin={geo.coords} height={300} />
        </Suspense>
      ) : null}
      <div className="list">
        {requests?.map((r, i) => <RequestCard key={r.id} request={r} rank={i + 1} actions={claimButton(r.id)} />)}
      </div>
    </section>
  );
}
