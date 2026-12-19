import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/Icon';
import RequestCard from '../components/RequestCard';
import StockPanel from '../components/StockPanel';
import { ErrorBox, Spinner } from '../components/StatusMessage';
import VolunteerEntry from '../components/VolunteerEntry';
import { ApiError, deliverRequest, listRequests, releaseRequest } from '../lib/api';
import { NEED_LABEL, timeAgo } from '../lib/format';
import { isVerified, useIdentity } from '../lib/identity';
import type { RankedRequest } from '../lib/types';

function DeliverControls({ request, onDone }: { request: RankedRequest; onDone: (delivered: boolean) => void }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await deliverRequest(request.id, note.trim() || undefined);
      onDone(true);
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
      onDone(false);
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
        <Icon name="check" /> {busy ? 'Saving…' : 'Mark delivered'}
      </button>
      <button className="btn btn-quiet" onClick={() => void release()} disabled={busy} title="Can't go? Put it back in the open list">
        <Icon name="undo" /> Release
      </button>
      {error ? <p className="field-error" role="alert"><Icon name="alert" /> {error}</p> : null}
    </div>
  );
}

export default function MyClaimsPage() {
  const { identity } = useIdentity();
  const [claimed, setClaimed] = useState<RankedRequest[] | null>(null);
  const [delivered, setDelivered] = useState<RankedRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [thanks, setThanks] = useState(false);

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
    setThanks(false);
    void load();
  }, [load]);

  if (!identity) {
    return (
      <div className="page page--form">
        <section className="card gate">
          <span className="gate-icon"><Icon name="hand-heart" /></span>
          <h1>My claims</h1>
          <p className="muted">Sign in as a volunteer to see the requests you have claimed.</p>
          <VolunteerEntry className="btn btn-primary" returnTo="/my-claims" />
        </section>
      </div>
    );
  }

  const verified = isVerified(identity);
  const anyExact = claimed?.some((r) => r.location_precision === 'exact');

  return (
    <div className="page page--narrow">
      <div className="page-head">
        <div>
          <h1>My claims</h1>
          <p className="lead small">
            {verified || anyExact
              ? 'Exact locations are shown because your volunteer account is verified. Please don’t share them.'
              : 'Locations stay approximate (about 1 km) until a coordinator verifies your account.'}
          </p>
        </div>
        <Link to="/requests" className="btn btn-ghost"><Icon name="ranking" /> Find requests</Link>
      </div>
      {error ? <ErrorBox title="Could not load your claims" onRetry={() => void load()}>{error}</ErrorBox> : null}
      {thanks ? (
        <div className="ok-box" role="status">
          <span className="box-head"><span className="success-mark" style={{ width: 32, height: 32, fontSize: '1rem' }}><Icon name="check" /></span> Delivery recorded. Thank you.</span>
        </div>
      ) : null}

      <h2 className="section-title"><Icon name="hand-heart" /> Active <span className="count">({claimed?.length ?? '…'})</span></h2>
      {claimed === null && !error ? <Spinner label="Loading your claims…" /> : null}
      {claimed && claimed.length === 0 ? (
        <div className="card empty">
          <p>Nothing claimed right now.</p>
          <Link to="/requests" className="btn btn-primary"><Icon name="ranking" /> Find someone to help</Link>
        </div>
      ) : null}
      <div className="list">
        {claimed?.map((r) => (
          <RequestCard
            key={r.id}
            request={r}
            variant="claim"
            actions={<DeliverControls request={r} onDone={(d) => { setThanks(d); void load(); }} />}
          />
        ))}
      </div>

      {verified ? <StockPanel mode="volunteer" /> : null}

      <h2 className="section-title"><Icon name="check-circle" /> Delivered ({delivered?.length ?? 0})</h2>
      {delivered && delivered.length > 0 ? (
        <ul className="history">
          {delivered.map((r) => (
            <li key={r.id}>
              <Icon name="check" />
              <span>
                {NEED_LABEL[r.need]} for {r.people} {r.people === 1 ? 'person' : 'people'}{r.place_text ? ` near ${r.place_text}` : ''}
                <span className="muted small"> · {r.delivered_at ? `delivered ${timeAgo(r.delivered_at)}` : ''}{r.delivery_note ? ` · ${r.delivery_note}` : ''}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : delivered ? (
        <p className="muted">Deliveries you confirm will be listed here.</p>
      ) : null}
    </div>
  );
}
