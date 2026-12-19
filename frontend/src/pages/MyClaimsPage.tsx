import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import RequestCard from '../components/RequestCard';
import StockPanel from '../components/StockPanel';
import { ErrorBox, Spinner } from '../components/StatusMessage';
import { ApiError, deliverRequest, listRequests, releaseRequest } from '../lib/api';
import { timeAgo } from '../lib/format';
import { isVerified, useIdentity } from '../lib/identity';
import type { RankedRequest } from '../lib/types';

function DeliverControls({ request, onDone }: { request: RankedRequest; onDone: () => void }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await deliverRequest(request.id, note.trim() || undefined);
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not mark delivered');
      setBusy(false);
    }
  }

  async function release() {
    if (!window.confirm('Give this request back so another volunteer can take it?')) return;
    setBusy(true);
    setError(null);
    try {
      await releaseRequest(request.id);
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not release the request');
      setBusy(false);
    }
  }

  return (
    <div className="deliver">
      <input
        aria-label="Optional delivery note"
        placeholder="Optional note, e.g. 2 blankets given (no names)"
        maxLength={300}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <button className="btn btn-primary" onClick={() => void submit()} disabled={busy}>
        {busy ? 'Saving…' : '✓ Mark delivered'}
      </button>
      <button className="btn" onClick={() => void release()} disabled={busy} title="Can't go? Put it back in the open list">
        ↩ Release
      </button>
      {error ? <p className="field-error">{error}</p> : null}
    </div>
  );
}

export default function MyClaimsPage() {
  const { identity } = useIdentity();
  const [claimed, setClaimed] = useState<RankedRequest[] | null>(null);
  const [delivered, setDelivered] = useState<RankedRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!identity) return;
    setError(null);
    try {
      const [c, d] = await Promise.all([
        listRequests({ status: 'CLAIMED', mine: true }),
        listRequests({ status: 'DELIVERED', mine: true }),
      ]);
      setClaimed(c.requests);
      setDelivered(d.requests);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load your claims');
    }
  }, [identity]);

  useEffect(() => {
    setClaimed(null);
    setDelivered(null);
    void load();
  }, [load]);

  if (!identity) {
    return (
      <section className="card">
        <h1>My claims</h1>
        <p className="muted">Sign in as a volunteer to see the requests you have claimed.</p>
      </section>
    );
  }

  return (
    <section>
      <h1>My claims</h1>
      <p className="muted small">Exact locations are shown here because you are signed in. Please don't share them.</p>
      {error ? <ErrorBox title="Could not load your claims" onRetry={() => void load()}>{error}</ErrorBox> : null}
      {claimed === null && !error ? <Spinner label="Loading your claims…" /> : null}

      {claimed && claimed.length === 0 ? (
        <div className="card empty">
          Nothing claimed right now. <Link to="/requests">Find someone to help →</Link>
        </div>
      ) : null}
      <div className="list">
        {claimed?.map((r) => (
          <RequestCard key={r.id} request={r} actions={<DeliverControls request={r} onDone={() => void load()} />} />
        ))}
      </div>

      {isVerified(identity) ? <StockPanel mode="volunteer" /> : null}

      {delivered && delivered.length > 0 ? (
        <>
          <h2 className="section-title">Delivered ({delivered.length})</h2>
          <ul className="history">
            {delivered.map((r) => (
              <li key={r.id}>
                ✓ {r.people} {r.people === 1 ? 'person' : 'people'}{r.place_text ? ` near ${r.place_text}` : ''}
                <span className="muted small"> · {r.delivered_at ? timeAgo(r.delivered_at) : ''}{r.delivery_note ? ` · ${r.delivery_note}` : ''}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
