import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import Icon from '../components/Icon';
import RequestCard, { requestTitle } from '../components/RequestCard';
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
import { needsAttention, timeAgo } from '../lib/format';
import { useIdentity } from '../lib/identity';
import { PILOT, pilotQueue } from '../lib/serviceArea';
import { CLOSE_REASONS, type CloseReason, type RankedRequest } from '../lib/types';

/** Open requests shown before "Show all", so volunteers and inventory stay close on a busy night. */
const OPEN_PREVIEW = 8;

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

/** Pending verification first, then verified volunteers, then coordinators; stable within each group. */
function volunteerOrder(v: DirectoryVolunteer): number {
  return v.coordinator ? 2 : v.verified ? 1 : 0;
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

  const sorted = list ? [...list].sort((a, b) => volunteerOrder(a) - volunteerOrder(b)) : null;
  const pending = list?.filter((v) => !v.verified && !v.coordinator).length ?? 0;

  return (
    <div className="card">
      <h3 className="panel-title"><Icon name="users" /> Volunteers {pending > 0 ? <span className="badge">{pending} pending</span> : null}</h3>
      <p className="panel-sub">
        Verify someone only after you have checked who they are (phone call, NGO ID). Changes reach their app at their
        next sign-in or within about an hour.
      </p>
      {error ? <ErrorBox title="Volunteers" onRetry={() => void load()}>{error}</ErrorBox> : null}
      {list === null && !error ? <Spinner label="Loading volunteers…" /> : null}
      {list && list.length === 0 ? <p className="muted">Nobody has signed up yet.</p> : null}
      {sorted && sorted.length > 0 ? (
        <ul className="people">
          {sorted.map((v) => (
            <li key={v.sub}>
              <div>
                <strong>{v.name ?? 'No profile name yet'}</strong>
                {v.coordinator ? (
                  <span className="tag" title="Coordinators can always claim; manage this group in the AWS console">coordinator</span>
                ) : v.verified ? (
                  <span className="tag ok">verified</span>
                ) : (
                  <span className="tag tag-warn">not verified</span>
                )}
                <div className="muted small">
                  {v.email ?? v.sub}
                  {v.status !== 'CONFIRMED' ? ` · ${v.status.toLowerCase()}` : ''}
                  {v.created_at ? ` · joined ${timeAgo(v.created_at)}` : ''}
                </div>
              </div>
              {v.coordinator ? null : (
                <button className={`btn btn-sm${v.verified ? ' btn-ghost' : ' btn-primary'}`} disabled={busy === v.sub} onClick={() => void toggle(v)}>
                  {busy === v.sub ? '…' : v.verified ? 'Unverify' : <><Icon name="shield-check" /> Verify</>}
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
      <button className="btn btn-sm btn-ghost" onClick={() => void submit()} disabled={busy}><Icon name="x-circle" /> {busy ? 'Closing…' : 'Close request'}</button>
      {error ? <p className="field-error" role="alert"><Icon name="alert" /> {error}</p> : null}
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
      <button className="btn btn-sm btn-ghost" onClick={() => void submit()} disabled={busy}><Icon name="undo" /> {busy ? 'Releasing…' : 'Release claim'}</button>
      {error ? <p className="field-error" role="alert"><Icon name="alert" /> {error}</p> : null}
    </div>
  );
}

/** Same thresholds as the backend's scheduled check (needsAttention); nothing is recomputed here. */
function AttentionBox({ requests, onReveal }: { requests: RankedRequest[]; onReveal: () => void }) {
  const flagged = requests.map((r) => ({ r, kind: needsAttention(r) })).filter((x) => x.kind !== null);
  if (flagged.length === 0) {
    return (
      <div className="ok-box" role="status">
        <span className="box-head"><Icon name="check-circle" /> Nothing needs attention</span>
        <span className="small">No critical request has waited 30+ min unclaimed, and no claim is older than 2 h.</span>
      </div>
    );
  }
  return (
    <div className="error-box attention" role="status">
      <strong className="box-head"><Icon name="alert" /> Needs attention ({flagged.length})</strong>
      <ul>
        {flagged.map(({ r, kind }) => (
          <li key={r.id}>
            <Icon name={kind === 'critical-unclaimed' ? 'alert' : 'hourglass'} />
            <span>
              <strong>{kind === 'critical-unclaimed' ? 'Critical, unclaimed' : 'Claimed but not delivered'}</strong>:{' '}
              <a href={`#request-${r.id}`} onClick={onReveal}>{requestTitle(r)}{r.place_text ? ` near ${r.place_text}` : ''}</a>
              <span className="muted small"> · {kind === 'critical-unclaimed' ? `reported ${timeAgo(r.created_at)}` : `claimed ${timeAgo(r.claimed_at!)}`}</span>
            </span>
          </li>
        ))}
      </ul>
      <span className="small">Call volunteers for critical requests; release stuck claims below so someone else can go.</span>
    </div>
  );
}

/**
 * One owner for the coordinator's request data: OPEN and CLAIMED are fetched once here and shared by the
 * overview, the map, the request lists and the stock estimate. Every mutation reloads through `load`.
 */
function Dashboard() {
  const location = useLocation();
  const [open, setOpen] = useState<RankedRequest[] | null>(null);
  const [claimed, setClaimed] = useState<RankedRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [showAllOpen, setShowAllOpen] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      const [o, c] = await Promise.all([listRequests({ status: 'OPEN' }), listRequests({ status: 'CLAIMED' })]);
      setOpen(o.requests);
      setClaimed(c.requests);
    } catch (err) {
      setError(errorText(err, 'Could not load requests'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => void load(), [load]);

  const all = open && claimed ? [...claimed, ...open] : null;
  const area = all ? pilotQueue(all, 'city', null, false) : null;
  const reviewIds = new Set(area?.review.map((r) => r.id) ?? []);
  const attentionCount = all ? all.filter((r) => needsAttention(r) !== null).length : 0;

  // Deep links such as /coordinator#review: scroll once the lists exist.
  useEffect(() => {
    if (!all || !location.hash) return;
    document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'start' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all !== null, location.hash]);

  return (
    <div className="page page--operations">
      <div className="page-head">
        <div>
          <p className="kicker"><Icon name="dashboard" /> Coordinator · {PILOT.name} pilot</p>
          <h1>Coordinator dashboard</h1>
          <p className="lead small">What needs attention first, then requests, volunteers and inventory.</p>
        </div>
        <div className="row">
          <button className="btn btn-ghost" onClick={() => void load()} disabled={loading}><Icon name="refresh" /> {loading ? 'Refreshing…' : 'Refresh'}</button>
          <Link to="/requests" className="btn btn-dark"><Icon name="hand-heart" /> Back to volunteering</Link>
        </div>
      </div>

      <div className="dash">
        <nav className="dash-rail" aria-label="Dashboard sections">
          <a href="#overview"><Icon name="dashboard" /> Overview</a>
          <a href="#requests"><Icon name="ranking" /> Requests</a>
          <a href="#volunteers"><Icon name="users" /> Volunteers</a>
          <a href="#inventory"><Icon name="package" /> Inventory</a>
          <p className="rail-note">Counts come from the lists loaded on this page (up to 50 open and 50 claimed requests).</p>
        </nav>

        <div>
          <section id="overview" className="dash-section" aria-labelledby="overview-title">
            <h2 id="overview-title">Overview</h2>
            {error ? <ErrorBox title="Requests" onRetry={() => void load()}>{error}</ErrorBox> : null}
            {all === null && !error ? <Spinner label="Loading requests…" /> : null}
            {all ? <AttentionBox requests={all} onReveal={() => setShowAllOpen(true)} /> : null}
            {open && claimed ? (
              <>
                <div className="stats">
                  <div className="stat"><small><Icon name="ranking" /> Open</small><strong>{open.length}</strong></div>
                  <div className="stat"><small><Icon name="hand-heart" /> Claimed</small><strong>{claimed.length}</strong></div>
                  <div className={`stat${attentionCount ? ' is-alert' : ''}`}><small><Icon name="alert" /> Needs attention</small><strong>{attentionCount}</strong></div>
                </div>
                <p className="scope-note">
                  From the loaded lists, all areas{area && area.review.length ? `; ${area.review.length} outside the ${PILOT.name} pilot area` : ''}.
                  Delivered totals are not shown because this page does not load them.
                </p>
                <h3 className="section-title"><Icon name="map" /> {PILOT.name}: open and claimed</h3>
                <Suspense fallback={<Spinner label="Loading map…" />}>
                  <RequestMap size="panel" requests={area?.visible ?? []} emptyLabel={`No open or claimed requests in ${PILOT.name}`} />
                </Suspense>
              </>
            ) : null}
          </section>

          <section id="requests" className="dash-section" aria-labelledby="requests-title">
            <h2 id="requests-title">Requests</h2>
            {area && area.review.length > 0 ? (
              <div id="review" className="info-box" role="status">
                <span className="box-head"><Icon name="map-pin" /> Review: {area.review.length} outside the {PILOT.name} pilot area</span>
                <span className="small">These are not on the city map or in the volunteers’ {PILOT.name} view. Check the place and close or keep them.</span>
                <ul className="attention">
                  {area.review.map((r) => (
                    <li key={r.id}><a href={`#request-${r.id}`} onClick={() => setShowAllOpen(true)}>{requestTitle(r)}{r.place_text ? ` near ${r.place_text}` : ''}</a> <span className="muted small">· {r.status.toLowerCase()}</span></li>
                  ))}
                </ul>
              </div>
            ) : null}
            <h3 className="section-title">Claimed, not yet delivered <span className="count">({claimed?.length ?? '…'})</span></h3>
            {claimed === null && !error ? <Spinner label="Loading…" /> : null}
            {claimed && claimed.length === 0 ? <p className="muted">No open claims.</p> : null}
            <div className="list">
              {claimed?.map((r) => (
                <RequestCard key={r.id} request={r} outOfArea={reviewIds.has(r.id)} actions={<ReleaseControls request={r} onDone={() => void load()} />} />
              ))}
            </div>
            <h3 className="section-title">Open <span className="count">({open?.length ?? '…'})</span></h3>
            {open && open.length === 0 ? <p className="muted">No open requests.</p> : null}
            <div className="list">
              {open?.slice(0, showAllOpen ? undefined : OPEN_PREVIEW).map((r, i) => (
                <RequestCard key={r.id} request={r} rank={i + 1} outOfArea={reviewIds.has(r.id)} actions={<CloseControls request={r} onDone={() => void load()} />} />
              ))}
            </div>
            {open && open.length > OPEN_PREVIEW ? (
              <button className="btn btn-ghost btn-block" aria-expanded={showAllOpen} onClick={() => setShowAllOpen((v) => !v)}>
                <Icon name={showAllOpen ? 'arrow-left' : 'list'} /> {showAllOpen ? `Show the top ${OPEN_PREVIEW} only` : `Show all ${open.length} open requests`}
              </button>
            ) : null}
          </section>

          <section id="volunteers" className="dash-section" aria-labelledby="volunteers-title">
            <h2 id="volunteers-title" className="visually-hidden">Volunteers</h2>
            <VolunteersPanel />
          </section>

          <section id="inventory" className="dash-section" aria-labelledby="inventory-title">
            <h2 id="inventory-title" className="visually-hidden">Inventory</h2>
            <StockPanel mode="coordinator" openRequests={open} />
          </section>
        </div>
      </div>
    </div>
  );
}

export default function CoordinatorPage() {
  const { identity } = useIdentity();
  if (!identity?.groups.includes('coordinators')) {
    return (
      <div className="page page--form">
        <section className="card gate">
          <span className="gate-icon"><Icon name="lock" /></span>
          <h1>Coordinator dashboard</h1>
          <p className="muted">
            For NGO coordinators only. Sign in with an account in the Cognito <code>coordinators</code> group (added by the
            project owner in the AWS console; see docs/TEAM_ACCESS.md).
          </p>
          <Link to="/" className="btn btn-ghost"><Icon name="arrow-left" /> Go home</Link>
        </section>
      </div>
    );
  }
  // Remount per coordinator so no data from a previous session survives a sign-in change.
  return <Dashboard key={identity.sub} />;
}
