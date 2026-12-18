import type { ReactNode } from 'react';
import { formatDistance, mapLink, NEED_LABEL, priorityBand, timeAgo } from '../lib/format';
import type { RankedRequest } from '../lib/types';
import ScoreBreakdown from './ScoreBreakdown';

interface Props {
  request: RankedRequest;
  rank?: number;
  /** Action area (Claim / Deliver controls). */
  actions?: ReactNode;
}

export default function RequestCard({ request, rank, actions }: Props) {
  const band = priorityBand(request.score);
  const distance = formatDistance(request.distance_km);
  return (
    <article className={`card request-card band-${band}`}>
      <div className="request-head">
        {rank !== undefined ? <div className="rank" aria-label={`Rank ${rank}`}>#{rank}</div> : <div />}
        <div className="request-title">
          <h3>
            {NEED_LABEL[request.need]} for {request.people} {request.people === 1 ? 'person' : 'people'}
          </h3>
          <p className="muted">
            {request.place_text ? <>near <strong>{request.place_text}</strong> · </> : null}
            reported {timeAgo(request.created_at)}
            {distance ? <> · {distance}</> : null}
          </p>
          {request.location_precision === 'exact' ? (
            <p className="small">
              <a href={mapLink(request.lat, request.lon)} target="_blank" rel="noreferrer">📍 Open exact location in map</a>
            </p>
          ) : null}
        </div>
        <div className={`score score-${band}`} title="Priority score">
          {Math.round(request.score)}
          <small>{band}</small>
        </div>
      </div>

      {request.status === 'OPEN' ? (
        <>
          <p className="reason">{request.reason}</p>
          <ScoreBreakdown breakdown={request.score_breakdown} score={request.score} />
        </>
      ) : null}
      {request.delivery_note ? <p className="small">Delivery note: {request.delivery_note}</p> : null}

      <div className="tags">
        {request.is_simulated ? <span className="tag tag-sim">SIMULATED</span> : null}
        {request.reports_count > 1 ? <span className="tag">{request.reports_count} reports</span> : null}
        {request.urgency_words.map((w) => <span key={w} className="tag tag-urgent">{w}</span>)}
        <span className="tag" title="How the report was understood">{request.extraction_method === 'bedrock' ? 'AI extracted' : 'rule extracted'}</span>
        {request.location_source === 'geocoded' ? <span className="tag" title="Location was found from the place name in the report, not GPS">location from place name</span> : null}
        {request.location_precision === 'approximate' ? <span className="tag" title="Log in as a verified volunteer to see the exact spot">~1 km location</span> : null}
      </div>

      {actions ? <div className="card-actions">{actions}</div> : null}
    </article>
  );
}
