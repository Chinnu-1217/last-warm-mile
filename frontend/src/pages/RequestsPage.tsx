import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/Icon';
import RequestCard from '../components/RequestCard';
import { ErrorBox, Spinner } from '../components/StatusMessage';
import VolunteerEntry from '../components/VolunteerEntry';
import { ApiError, claimRequest, listRequests } from '../lib/api';
import { COGNITO_ENABLED, isVerified, useIdentity } from '../lib/identity';
import { inPilot, keepSelection, PILOT, pilotQueue, sameOrigin, type Scope } from '../lib/serviceArea';
import type { RankedRequest } from '../lib/types';
import { useGeolocation, type Coords } from '../lib/useGeolocation';

const RequestMap = lazy(() => import('../components/map/RequestMap'));

const REFRESH_MS = 60_000;
/** The API returns at most this many requests per list by default (ranked, then sliced). */
const API_PAGE = 50;

const SCOPES: Array<{ id: Scope; label: string }> = [
  { id: 'city', label: PILOT.name },
  { id: '5km', label: 'Within 5 km' },
  { id: '10km', label: 'Within 10 km' },
];

/**
 * Guests in a Cognito build see a sign-in panel instead of the queue. This is a UI choice that keeps polling
 * out of the signed-out page and avoids redirect loops after sign-out; the public approximate API still exists.
 */
export default function RequestsPage() {
  const { identity } = useIdentity();
  if (COGNITO_ENABLED && !identity) return <VolunteerGate />;
  // Remount per identity: no cached results or selection from a previous user survive a sign-in change.
  return <RequestsQueue key={identity?.sub ?? 'guest'} />;
}

function VolunteerGate() {
  return (
    <div className="page page--form">
      <section className="card gate" aria-labelledby="gate-title">
        <span className="gate-icon"><Icon name="hand-heart" /></span>
        <h1 id="gate-title">For volunteers</h1>
        <p className="lead">
          Sign in to see the ranked list of open requests in {PILOT.name}. Verified volunteers can claim a request and see
          its exact location.
        </p>
        <div className="hero-actions">
          <VolunteerEntry className="btn btn-primary btn-lg" />
          <Link to="/report" className="btn btn-ghost btn-lg"><Icon name="message" /> Report a need anonymously</Link>
        </div>
        <p className="small muted">New here? Create an account on the sign-in page. A coordinator verifies volunteers before they can claim.</p>
      </section>
    </div>
  );
}

type Loaded = { rows: RankedRequest[]; origin: Coords | null; at: Date };
type Notice = { kind: 'ok' | 'error'; text: string; link?: boolean };

function RequestsQueue() {
  const geo = useGeolocation();
  const { identity } = useIdentity();
  const verified = isVerified(identity);
  const coordinator = Boolean(identity?.groups.includes('coordinators'));

  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [scope, setScope] = useState<Scope>('city');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focusToken, setFocusToken] = useState(0);
  const [view, setView] = useState<'list' | 'map'>('list');
  const [claiming, setClaiming] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const seq = useRef(0);
  const hasData = useRef(false);

  const load = useCallback(async () => {
    const mine = ++seq.current; // only the latest request may update the page (rapid origin changes, refresh)
    const origin = geo.coords;
    setLoading(true);
    try {
      const res = await listRequests({ status: 'OPEN', ...(origin ?? {}) });
      if (mine !== seq.current) return;
      hasData.current = true;
      setData({ rows: res.requests, origin, at: new Date() });
      setError(null);
      setRefreshError(null);
    } catch (err) {
      if (mine !== seq.current) return;
      const msg = err instanceof ApiError ? err.message : 'Could not load requests.';
      // Keep the last good list on a failed background refresh, and say so.
      if (hasData.current) setRefreshError(msg);
      else setError(msg);
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [geo.coords]);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    if (!geo.coords) setScope('city');
  }, [geo.coords]);

  const distancesCurrent = Boolean(data && sameOrigin(data.origin, geo.coords));
  const q = pilotQueue(data?.rows ?? [], scope, geo.coords, distancesCurrent);
  const nearbyUsable = Boolean(geo.coords && inPilot(geo.coords) && distancesCurrent);
  const outsidePilot = Boolean(geo.coords && !inPilot(geo.coords));
  const selected = keepSelection(selectedId, q.visible);

  // A refresh or scope change removed the selected request: close its stale highlight.
  useEffect(() => {
    if (selectedId !== null && selected === null) setSelectedId(null);
  }, [selectedId, selected]);

  function showOnMap(id: string) {
    setSelectedId(id);
    setFocusToken((t) => t + 1);
    setView('map');
  }

  function viewRequest(id: string) {
    setSelectedId(id);
    setView('list');
    requestAnimationFrame(() => {
      const el = document.getElementById(`request-${id}`);
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      el?.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
      el?.querySelector<HTMLElement>('summary')?.focus({ preventScroll: true });
    });
  }

  async function onClaim(id: string) {
    setClaiming(id);
    setNotice(null);
    try {
      await claimRequest(id);
      setNotice({ kind: 'ok', text: 'Claimed. This request is yours now. Please go as soon as you can.', link: true });
    } catch (err) {
      const e = err instanceof ApiError ? err : new ApiError(0, 'Could not claim');
      setNotice({
        kind: 'error',
        text: e.status === 409 ? 'Another volunteer just claimed this request. The list has been refreshed: please pick another one.' : e.message,
      });
    } finally {
      setClaiming(null);
      void load();
    }
  }

  const claimButton = (id: string) =>
    verified ? (
      <button className="btn btn-primary claim-btn" onClick={() => void onClaim(id)} disabled={claiming !== null}>
        <Icon name="hand-heart" /> {claiming === id ? 'Claiming…' : 'Claim this request'}
      </button>
    ) : undefined;

  const areaLabel = q.effective === 'city' ? `in ${PILOT.name}` : `within ${q.effective === '5km' ? 5 : 10} km of you`;
  const rows = data?.rows ?? [];

  return (
    <div className="page page--operations">
      <div className="page-head">
        <div>
          <p className="kicker"><Icon name="map-pin" /> {PILOT.name} pilot</p>
          <h1>Find requests</h1>
          <p className="lead small">Most urgent first: ranked by cold, number of people, waiting time and independent reports.</p>
        </div>
        <div className="queue-meta">
          {data ? <span>Updated {data.at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · refreshes every minute</span> : null}
          <button className="btn btn-ghost btn-sm" onClick={() => void load()} disabled={loading}>
            <Icon name="refresh" /> {loading && data ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </div>

      <div className="queue-toolbar">
        <div className="segmented" role="group" aria-label="Which area to show">
          {SCOPES.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={q.effective === s.id}
              disabled={s.id !== 'city' && !nearbyUsable}
              title={s.id !== 'city' && !nearbyUsable ? 'Share your location inside Varanasi to filter by distance' : undefined}
              onClick={() => setScope(s.id)}
            >
              {s.label}
            </button>
          ))}
        </div>
        {geo.coords ? (
          <span className="queue-meta"><Icon name="locate" /> {outsidePilot ? 'Your location is outside Varanasi' : distancesCurrent ? 'Distances from your location' : 'Updating distances…'}</span>
        ) : (
          <button className="btn btn-ghost btn-sm" onClick={geo.locate} disabled={geo.status === 'locating'}>
            <Icon name="locate" /> {geo.status === 'locating' ? 'Finding you…' : 'Use my location'}
          </button>
        )}
      </div>
      {geo.error ? <p className="field-error"><Icon name="alert" /> {geo.error} Showing all of {PILOT.name}.</p> : null}
      {outsidePilot ? (
        <div className="info-box" role="status">
          <span className="box-head"><Icon name="info" /> You appear to be outside {PILOT.name}</span>
          <span>This pilot covers {PILOT.name}, so the full {PILOT.name} queue is shown and the map stays on the city.</span>
        </div>
      ) : null}

      {identity && !verified ? (
        <div className="warn-box" role="status">
          <span className="box-head"><Icon name="hourglass" /> Your account is waiting for verification</span>
          <span>
            You can browse approximate locations now. A coordinator verifies volunteers before they can claim requests and see exact
            locations. Once verified, sign out and in again. <Link to="/profile">Your profile</Link>
          </span>
        </div>
      ) : null}
      {!identity ? (
        <div className="info-box" role="status">
          <span className="box-head"><Icon name="lock" /> Approximate locations</span>
          <span>Sign in as a verified volunteer to claim requests and see exact locations.</span>
        </div>
      ) : null}

      {refreshError ? (
        <div className="warn-box" role="status">
          <span className="box-head"><Icon name="alert" /> Couldn’t refresh: {refreshError}</span>
          <span>Showing the list from {data?.at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. <button className="link-btn" onClick={() => void load()}>Try again</button></span>
        </div>
      ) : null}

      {loading && data === null && !error ? <Spinner label="Loading requests…" /> : null}
      {error && !data ? <ErrorBox title="Could not load requests" onRetry={() => void load()}>{error}</ErrorBox> : null}

      {data ? (
        <>
          <div className="view-tabs">
            <div className="segmented" role="group" aria-label="View">
              <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}><Icon name="list" /> List ({q.visible.length})</button>
              <button type="button" aria-pressed={view === 'map'} onClick={() => setView('map')}><Icon name="map" /> Map</button>
            </div>
          </div>
          <div className="queue-layout" data-view={view}>
            <section className="queue-list" aria-label="Open requests">
              <p className="count-line" aria-live="polite">
                <strong>{q.visible.length}</strong> open {q.visible.length === 1 ? 'request' : 'requests'} {areaLabel}
                {rows.length >= API_PAGE ? <> · from the top {rows.length} loaded</> : null}
              </p>
              {rows.length === 0 ? (
                <div className="card empty">
                  <span className="empty-icon"><Icon name="check" /></span>
                  <h2>No open requests right now</h2>
                  <p>New reports appear here automatically. Thank you for checking.</p>
                </div>
              ) : q.visible.length === 0 ? (
                <div className="card empty">
                  <h2>{q.effective === 'city' ? `No open requests in ${PILOT.name}` : 'No nearby matches in the loaded requests'}</h2>
                  {q.effective !== 'city' ? (
                    <button className="btn btn-primary" onClick={() => setScope('city')}>Show {PILOT.name}</button>
                  ) : null}
                </div>
              ) : (
                <div className="list">
                  {q.visible.map((r, i) => (
                    <RequestCard
                      key={r.id}
                      request={r}
                      rank={i + 1}
                      selected={r.id === selected}
                      showDistance={nearbyUsable}
                      onShowOnMap={() => showOnMap(r.id)}
                      actions={claimButton(r.id)}
                    />
                  ))}
                </div>
              )}
              {q.review.length > 0 ? (
                <p className="map-note">
                  <Icon name="info" /> {q.review.length} loaded {q.review.length === 1 ? 'request is' : 'requests are'} outside the {PILOT.name} pilot area (or
                  too close to its edge to tell) and {q.review.length === 1 ? 'is' : 'are'} not shown here.
                  {coordinator ? <> <Link to="/coordinator#review">Review on the coordinator dashboard</Link></> : ' Coordinators review them.'}
                </p>
              ) : null}
            </section>
            <aside className="map-column" aria-label="Map of the requests in the list">
              <Suspense fallback={<Spinner label="Loading map…" />}>
                <RequestMap
                  size="queue"
                  requests={q.visible}
                  origin={q.origin}
                  selectedId={selected}
                  focusToken={focusToken}
                  onSelect={setSelectedId}
                  onViewRequest={viewRequest}
                  emptyLabel={`No open requests ${areaLabel}`}
                />
              </Suspense>
              <p className="map-note"><Icon name="lock" /> Shaded circles are approximate areas (about 1 km). Exact dots are shown only to verified volunteers.</p>
            </aside>
          </div>
        </>
      ) : null}

      {notice ? (
        <div className={`toast ${notice.kind === 'ok' ? 'ok-box' : 'error-box'}`} role="status">
          <span className="box-head">
            <Icon name={notice.kind === 'ok' ? 'check-circle' : 'alert'} /> {notice.text}
          </span>
          <span className="row">
            {notice.link ? <Link to="/my-claims">Go to My claims →</Link> : null}
            <button className="link-btn" onClick={() => setNotice(null)}>Dismiss</button>
          </span>
        </div>
      ) : null}
    </div>
  );
}
