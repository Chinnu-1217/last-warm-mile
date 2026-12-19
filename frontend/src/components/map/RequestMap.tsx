import 'leaflet/dist/leaflet.css';
import { useEffect } from 'react';
import { Circle, CircleMarker, MapContainer, Popup, TileLayer, useMap } from 'react-leaflet';
import { NEED_LABEL, mapLink, priorityBand, timeAgo } from '../../lib/format';
import type { RankedRequest } from '../../lib/types';
import { APPROX_RADIUS_M, BAND_COLOR, DEFAULT_CENTER, DEFAULT_ZOOM, TILE_ATTRIBUTION, TILE_URL } from './mapConfig';

type MapRequest = RankedRequest & { location_precision?: 'exact' | 'approximate' };

function FitToRequests({ requests, origin }: { requests: MapRequest[]; origin?: { lat: number; lon: number } | null }) {
  const map = useMap();
  const key = requests.map((r) => r.id).join(',') + (origin ? `|${origin.lat},${origin.lon}` : '');
  useEffect(() => {
    const pts: Array<[number, number]> = requests.map((r) => [r.lat, r.lon]);
    if (origin) pts.push([origin.lat, origin.lon]);
    if (pts.length === 1) map.setView(pts[0]!, 15);
    else if (pts.length > 1) map.fitBounds(pts, { padding: [30, 30], maxZoom: 16 });
    // Only refit when the set of requests changes, not on every 30 s refresh of the same list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return null;
}

/**
 * Colour-coded requests (same bands as the cards). Exact locations (verified volunteers) are dots with a
 * directions link; approximate ones (public) are shaded ~700 m areas, so the map never suggests more precision
 * than the API gave.
 */
export default function RequestMap({ requests, origin, height = 340 }: { requests: MapRequest[]; origin?: { lat: number; lon: number } | null; height?: number }) {
  return (
    <div className="map-wrap" style={{ height }}>
      <MapContainer center={DEFAULT_CENTER} zoom={DEFAULT_ZOOM} scrollWheelZoom={false} style={{ height: '100%' }}>
        <TileLayer url={TILE_URL} attribution={TILE_ATTRIBUTION} />
        <FitToRequests requests={requests} origin={origin} />
        {origin ? <CircleMarker center={[origin.lat, origin.lon]} radius={6} pathOptions={{ color: '#fff', fillColor: '#3b82f6', fillOpacity: 1, weight: 2 }} /> : null}
        {requests.map((r) => {
          const band = priorityBand(r.score);
          const color = BAND_COLOR[band];
          const exact = r.location_precision === 'exact';
          const popup = (
            <Popup>
              <strong>{NEED_LABEL[r.need]} for {r.people} {r.people === 1 ? 'person' : 'people'}</strong>
              <br />
              {r.place_text ? <>near {r.place_text} · </> : null}score {r.score} ({band}) · {timeAgo(r.created_at)}
              <br />
              {exact ? (
                <a href={mapLink(r.lat, r.lon)} target="_blank" rel="noreferrer">Open exact location</a>
              ) : (
                <span>Approximate area. Verified volunteers see the exact spot.</span>
              )}
            </Popup>
          );
          return exact ? (
            <CircleMarker key={r.id} center={[r.lat, r.lon]} radius={10} pathOptions={{ color: '#111', weight: 1.5, fillColor: color, fillOpacity: 0.95 }}>
              {popup}
            </CircleMarker>
          ) : (
            <Circle key={r.id} center={[r.lat, r.lon]} radius={APPROX_RADIUS_M} pathOptions={{ color, weight: 1, fillColor: color, fillOpacity: 0.3 }}>
              {popup}
            </Circle>
          );
        })}
      </MapContainer>
      <ul className="map-legend" aria-label="Map legend">
        {(Object.keys(BAND_COLOR) as Array<keyof typeof BAND_COLOR>).map((b) => (
          <li key={b}><span className="dot" style={{ background: BAND_COLOR[b] }} />{b}</li>
        ))}
      </ul>
    </div>
  );
}
