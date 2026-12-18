import { useCallback, useEffect, useState } from 'react';
import RequestCard from '../components/RequestCard';
import { ErrorBox, Spinner } from '../components/StatusMessage';
import { ApiError, listRequests } from '../lib/api';
import type { RankedRequest } from '../lib/types';
import { useGeolocation } from '../lib/useGeolocation';

const REFRESH_MS = 60_000;

export default function RequestsPage() {
  const geo = useGeolocation();
  const [requests, setRequests] = useState<RankedRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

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
  }, [geo.coords]);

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

      {loading && requests === null ? <Spinner label="Loading requests…" /> : null}
      {error ? <ErrorBox title="Could not load requests" onRetry={() => void load()}>{error}</ErrorBox> : null}
      {requests && requests.length === 0 && !error ? (
        <div className="card empty">No open requests right now. 🎉</div>
      ) : null}
      <div className="list">
        {requests?.map((r, i) => <RequestCard key={r.id} request={r} rank={i + 1} />)}
      </div>
    </section>
  );
}
