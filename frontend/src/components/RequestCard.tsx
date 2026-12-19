import type { ReactNode } from 'react';
import { directionsLink, formatDistance, mapLink, NEED_LABEL, priorityBand, timeAgo } from '../lib/format';
import type { RankedRequest } from '../lib/types';
import Icon from './Icon';
import ScoreBreakdown from './ScoreBreakdown';

interface Props {
  request: RankedRequest;
  rank?: number;
  /** Action area (Claim / Deliver / Close controls). */
  actions?: ReactNode;
  /** Highlighted because it is selected on the map. */
  selected?: boolean;
  /** Shows a "Show on map" button. */
  onShowOnMap?: () => void;
  /** Coordinator review: outside the Varanasi pilot area (or too close to its edge to tell). */
  outOfArea?: boolean;
  /** Active claim layout: location and directions first. */
  variant?: 'queue' | 'claim';
  /** Show the server's distance. Off when the viewer's origin is outside the pilot or the distances are stale. */
  showDistance?: boolean;
}

const BAND_ICON = { critical: 'alert', high: 'alert', medium: 'info', low: 'info' } as const;
const STATUS_LABEL: Record<RankedRequest['status'], string> = { OPEN: 'Open', CLAIMED: 'Claimed', DELIVERED: 'Delivered', CLOSED: 'Closed' };

export function requestTitle(r: Pick<RankedRequest, 'need' | 'people'>): string {
  return `${NEED_LABEL[r.need]} for ${r.people} ${r.people === 1 ? 'person' : 'people'}`;
}

/**
 * One request. The hierarchy reads at a glance: priority, title, place, the server's reason, then facts.
 * Score maths, extraction method and location source sit in a native disclosure. Open requests only show a
 * priority; after a claim the score is no longer a current urgency estimate, so the card shows the status.
 */
export default function RequestCard({ request, rank, actions, selected, onShowOnMap, outOfArea, variant = 'queue', showDistance = true }: Props) {
  const open = request.status === 'OPEN';
  const band = priorityBand(request.score);
  const distance = showDistance ? formatDistance(request.distance_km) : null;
  const exact = request.location_precision === 'exact';
  const since = request.status === 'CLAIMED' && request.claimed_at ? `Claimed ${timeAgo(request.claimed_at)}` : null;

  return (
    <article
      id={`request-${request.id}`}
      className={`card request-card ${open ? `band-${band}` : 'is-closed-band'}${selected ? ' is-selected' : ''}`}
      aria-current={selected || undefined}
    >
      <div className="rc-top">
        <div className="rc-top-left">
          {open ? (
            <span className={`priority priority-${band}`}><Icon name={BAND_ICON[band]} /> {band}</span>
          ) : (
            <span className="priority priority-status"><Icon name={request.status === 'CLAIMED' ? 'hand-heart' : 'check'} /> {since ?? STATUS_LABEL[request.status]}</span>
          )}
          {rank !== undefined ? <span className="rank" aria-label={`Rank ${rank}`}>#{rank}</span> : null}
          {request.is_simulated ? <span className="tag tag-sim" title="Demo data, not a real person">SIMULATED</span> : null}
          {outOfArea ? <span className="tag tag-review" title="Outside the Varanasi pilot area, or too close to its edge to tell">Outside pilot area</span> : null}
        </div>
        {distance ? <span className="rc-distance"><Icon name="navigation" /> {distance}</span> : null}
      </div>

      <h3 className="rc-title">{requestTitle(request)}</h3>
      <p className={`rc-place${request.place_text ? '' : ' unnamed'}`}>
        <Icon name="map-pin" />
        {request.place_text ? <span>near {request.place_text}</span> : <span>No place named in the report</span>}
      </p>

      {variant === 'claim' && exact ? (
        <div className="row">
          <a className="btn btn-dark btn-sm" href={directionsLink(request.lat, request.lon)} target="_blank" rel="noreferrer">
            <Icon name="navigation" /> Get directions
          </a>
          <a className="rc-link" href={mapLink(request.lat, request.lon)} target="_blank" rel="noreferrer">
            <Icon name="map" /> Open exact location in map
          </a>
        </div>
      ) : null}

      {open ? <p className="reason">{request.reason}</p> : null}

      <ul className="rc-meta">
        <li><Icon name="thermometer" /> {request.temp_c === null ? 'Temperature unavailable' : `${request.temp_c.toFixed(0)}°C`}</li>
        <li><Icon name="clock" /> Reported {timeAgo(request.created_at)}</li>
        {request.reports_count > 1 ? <li><Icon name="users" /> {request.reports_count} reports</li> : null}
        <li><Icon name={exact ? 'locate' : 'map-pin'} /> {exact ? 'Exact location' : 'Approximate area (~1 km)'}</li>
        {request.urgency_words.map((w) => <li key={w}><span className="tag tag-urgent" title="Urgent word in the report">{w}</span></li>)}
      </ul>


      {request.delivery_note ? <p className="small muted">Delivery note: {request.delivery_note}</p> : null}

      <details className="why">
        <summary>
          <Icon name="info" /> {open ? 'Why this priority?' : 'How this request was understood'}
          <Icon name="chevron-down" className="chev" />
        </summary>
        <div className="why-body">
          {open ? (
            <>
              <div className="why-score">
                <strong>{Math.round(request.score)}</strong>
                <span className="muted">priority score · {band}</span>
              </div>
              <ScoreBreakdown breakdown={request.score_breakdown} score={request.score} />
              <p className="why-formula">4 points per degree below 10°C, 3 per person (up to 6), 5 per hour waiting and 5 per extra independent report.</p>
            </>
          ) : null}
          <div className="tags">
            {request.is_simulated ? <span className="tag tag-sim">SIMULATED</span> : null}
            <span className="tag" title="How the report text was understood">
              {request.extraction_method === 'bedrock' ? 'AI extracted (Amazon Bedrock)' : 'Rule-based extraction'}
            </span>
            {request.location_source === 'geocoded' ? (
              <span className="tag" title="Location was found from the place name in the report, not GPS">location from place name</span>
            ) : request.location_source === 'device' ? (
              <span className="tag" title="The reporter shared a device location or picked a point">location from reporter’s pin</span>
            ) : null}
            {exact ? null : <span className="tag" title="Verified volunteers see the exact spot">~1 km location</span>}
          </div>
        </div>
      </details>

      {onShowOnMap || actions || (variant === 'queue' && exact) ? (
        <div className="card-actions">
          <span className="row">
            {onShowOnMap ? (
              <button type="button" className="btn btn-quiet btn-sm" onClick={onShowOnMap}>
                <Icon name="map" /> Show on map
              </button>
            ) : null}
            {variant === 'queue' && exact ? (
              <a className="rc-link" href={mapLink(request.lat, request.lon)} target="_blank" rel="noreferrer">
                <Icon name="external" /> Open exact location in map
              </a>
            ) : null}
          </span>
          {actions}
        </div>
      ) : null}
    </article>
  );
}
