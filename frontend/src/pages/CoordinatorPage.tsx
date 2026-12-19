import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import RequestCard from '../components/RequestCard';
import StockPanel from '../components/StockPanel';
import { ErrorBox, Spinner } from '../components/StatusMessage';
import {
  ApiError,
  closeRequest,
  listRequests,
  listVolunteers,
  releaseRequest,
  setVolunteerVerified,
  type DirectoryVolunteer,
} from '../lib/api';
import { NEED_LABEL, needsAttention, timeAgo } from '../lib/format';
import { useIdentity } from '../lib/identity';
import { CLOSE_REASONS, type CloseReason, type RankedRequest } from '../lib/types';

const RequestMap = lazy(() => import('../components/map/RequestMap'));

const REASON_LABELS: Record<CloseReason, string> = {
  test: 'Test report',
  duplicate: 'Duplicate',
  invalid: 'Not a real need / spam',
  resolved: 'Already helped another way',
  other: 'Other',
};

function errorText(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

function VolunteersPanel() {
  const [list, setList] = useState<DirectoryVolunteer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setList((await listVolunteers()).volunteers);
    } catch (err) {
      setError(errorText(err, 'Could not load volunteers'));
    }
  }, []);
  useEffect(() => void load(), [load]);

  async function toggle(v: DirectoryVolunteer) {
    if (v.verified && !window.confirm(`Remove verification from ${v.name ?? v.email ?? v.sub}? They will no longer see exact locations or claim requests.`)) return;
    setBusy(v.sub);
    try {
      const { volunteer } = await setVolunteerVerified(v.sub, !v.verified);
      setList((prev) => prev?.map((x) => (x.sub === v.sub ? volunteer : x)) ?? null);
    } catch (err) {
      setError(errorText(err, 'Could not update the volunteer'));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="card">
      <h2 className="panel-title">Volunteers</h2>
      <p className="muted small">
        Verify someone only after you have checked who they are (phone call, NGO ID). Changes reach their app at their
        next sign-in or within about an hour.
      </p>
      {error ? <ErrorBox title="Volunteers" onRetry={() => void load()}>{error}</ErrorBox> : null}
      {list === null && !error ? <Spinner label="Loading volunteers…" /> : null}
      {list && list.length === 0 ? <p className="muted">Nobody has signed up yet.</p> : null}
      {list && list.length > 0 ? (
        <ul className="people">
          {list.map((v) => (
            <li key={v.sub}>
              <div>
                <strong>{v.name ?? 'No profile name yet'}</strong>
                {v.coordinator ? (
                  <span className="tag" title="Coordinators can always claim; manage this group in the AWS console">coordinator</span>
                ) : v.verified ? (
                  <span className="tag ok">verified</span>
                ) : (
                  <span className="tag tag-urgent">not verified</span>
                )}
                <div className="muted small">
                  {v.email ?? v.sub}
                  {v.status !== 'CONFIRMED' ? ` · ${v.status.toLowerCase()}` : ''}
                  {v.created_at ? ` · joined ${timeAgo(v.created_at)}` : ''}
                </div>
              </div>
              {v.coordinator ? null : (
                <button className={`btn btn-sm${v.verified ? '' : ' btn-primary'}`} disabled={busy === v.sub} onClick={() => void toggle(v)}>
                  {busy === v.sub ? '…' : v.verified ? 'Unverify' : 'Verify'}
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function CloseControls({ request, onDone }: { request: RankedRequest; onDone: () => void }) {
  const [reason, setReason] = useState<CloseReason>('test');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit() {
    if (!window.confirm(`Close this request as "${REASON_LABELS[reason]}"? It leaves the volunteers' list.`)) return;
    setBusy(true);
    setError(null);
    try {
      await closeRequest(request.id, reason);
      onDone();
    } catch (err) {
      setError(errorText(err, 'Could not close the request'));
      setBusy(false);
    }
  }
  return (
    <div className="deliver">
      <select aria-label="Why close this request" value={reason} onChange={(e) => setReason(e.target.value as CloseReason)}>
        {CLOSE_REASONS.map((r) => (
          <option key={r} value={r}>{REASON_LABELS[r]}</option>
        ))}
      </select>
      <button className="btn btn-sm" onClick={() => void submit()} disabled={busy}>{busy ? 'Closing…' : 'Close request'}</button>
      {error ? <p className="field-error">{error}</p> : null}
    </div>
  );
}

function ReleaseControls({ request, onDone }: { request: RankedRequest; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit() {
    if (!window.confirm('Release this claim? The request goes back to the open list for any volunteer.')) return;
    setBusy(true);
    setError(null);
    try {
      await releaseRequest(request.id);
      onDone();
    } catch (err) {
      setError(errorText(err, 'Could not release the claim'));
      setBusy(false);
    }
  }
  return (
    <div className="deliver">
      <span className="muted small">Claimed {request.claimed_at ? timeAgo(request.claimed_at) : ''}</span>
      <button className="btn btn-sm" onClick={() => void submit()} disabled={busy}>{busy ? 'Releasing…' : '↩ Release claim'}</button>
      {error ? <p className="field-error">{error}</p> : null}
    </div>
  );
}

function AttentionBox({ requests }: { requests: RankedRequest[] }) {
  const flagged = requests.map((r) => ({ r, kind: needsAttention(r) })).filter((x) => x.kind !== null);
  if (flagged.length === 0) return <p className="ok small">✓ Nothing needs attention: no critical request waiting 30+ min, no claim older than 2 h.</p>;
  return (
    <div className="error-box attention" role="status">
      <strong>Needs attention ({flagged.length})</strong>
      <ul>
        {flagged.map(({ r, kind }) => (
          <li key={r.id}>
            {kind === 'critical-unclaimed' ? '🔴 Critical, unclaimed' : '⏳ Claimed but not delivered'}: {NEED_LABEL[r.need]} for {r.people}
            {r.place_text ? ` near ${r.place_text}` : ''}
            <span className="muted small"> · {kind === 'critical-unclaimed' ? `reported ${timeAgo(r.created_at)}` : `claimed ${timeAgo(r.claimed_at!)}`}</span>
          </li>
        ))}
      </ul>
      <span className="muted small">Call volunteers for critical requests; release stuck claims below so someone else can go.</span>
    </div>
  );
}

function RequestsPanel() {
  const [open, setOpen] = useState<RankedRequest[] | null>(null);
  const [claimed, setClaimed] = useState<RankedRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [o, c] = await Promise.all([listRequests({ status: 'OPEN' }), listRequests({ status: 'CLAIMED' })]);
      setOpen(o.requests);
      setClaimed(c.requests);
    } catch (err) {
      setError(errorText(err, 'Could not load requests'));
    }
  }, []);
  useEffect(() => void load(), [load]);

  return (
    <>
      {error ? <ErrorBox title="Requests" onRetry={() => void load()}>{error}</ErrorBox> : null}
      {open && claimed ? <AttentionBox requests={[...claimed, ...open]} /> : null}
      {open && claimed && open.length + claimed.length > 0 ? (
        <>
          <h2 className="section-title">Map: open and claimed</h2>
          <Suspense fallback={<Spinner label="Loading map…" />}>
            <RequestMap requests={[...claimed, ...open]} height={380} />
          </Suspense>
        </>
      ) : null}
      <StockPanel mode="coordinator" openRequests={open} />
      <h2 className="section-title">Claimed, not yet delivered ({claimed?.length ?? '…'})</h2>
      {claimed === null && !error ? <Spinner label="Loading…" /> : null}
      {claimed && claimed.length === 0 ? <p className="muted">No open claims.</p> : null}
      <div className="list">
        {claimed?.map((r) => <RequestCard key={r.id} request={r} actions={<ReleaseControls request={r} onDone={() => void load()} />} />)}
      </div>
      <h2 className="section-title">Open ({open?.length ?? '…'})</h2>
      {open && open.length === 0 ? <p className="muted">No open requests.</p> : null}
      <div className="list">
        {open?.map((r, i) => <RequestCard key={r.id} request={r} rank={i + 1} actions={<CloseControls request={r} onDone={() => void load()} />} />)}
      </div>
    </>
  );
}

export default function CoordinatorPage() {
  const { identity } = useIdentity();
  if (!identity?.groups.includes('coordinators')) {
    return (
      <section className="card">
        <h1>Coordinator dashboard</h1>
        <p className="muted">
          For NGO coordinators only. Sign in with an account in the Cognito <code>coordinators</code> group (added by the
          project owner in the AWS console; see docs/TEAM_ACCESS.md).
        </p>
      </section>
    );
  }
  return (
    <section>
      <div className="page-head">
        <h1>Coordinator dashboard</h1>
      </div>
      <VolunteersPanel />
      <RequestsPanel />
      <p className="muted small">Duplicate merging and alerts come next (Phase 6).</p>
    </section>
  );
}
