import 'leaflet/dist/leaflet.css';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Circle, CircleMarker, MapContainer, Popup, TileLayer, useMap } from 'react-leaflet';
import { NEED_LABEL, mapLink, priorityBand, timeAgo } from '../../lib/format';
import { PILOT_BOUNDS } from '../../lib/serviceArea';
import type { RankedRequest } from '../../lib/types';
import { APPROX_RADIUS_M, BAND_COLOR, DEFAULT_CENTER, DEFAULT_ZOOM, TILE_ATTRIBUTION, TILE_URL } from './mapConfig';

type MapRequest = RankedRequest & { location_precision?: 'exact' | 'approximate' };
type Point = { lat: number; lon: number };

const reducedMotion = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

/**
 * Controls the view:
 *  - Fits to the given points. The key is built from the sorted ids and coordinates (plus origin), so a
 *    ranking-only refresh (same requests, new order or scores) never resets a map the volunteer has panned.
 *    No points: the Varanasi pilot overview. One point: a capped local zoom. Several: padded bounds.
 *  - While the map is hidden (mobile List tab) it has no size; the fit waits until it is shown, and a
 *    ResizeObserver calls invalidateSize so tiles are never laid out for a zero-width map.
 *  - "Show on map" pans to the selected request; that deliberate view replaces the pending automatic fit.
 */
function ViewController({ requests, origin, focusRequest, focusToken }: { requests: MapRequest[]; origin?: Point | null; focusRequest?: MapRequest; focusToken: number }) {
  const map = useMap();
  const key = useMemo(
    () =>
      requests
        .map((r) => `${r.id}@${r.lat},${r.lon}`)
        .sort()
        .join('|') + (origin ? `#${origin.lat},${origin.lon}` : ''),
    [requests, origin],
  );
  const fitted = useRef<string | null>(null);
  const latest = useRef({ requests, origin, key });
  latest.current = { requests, origin, key };

  const fit = useCallback(() => {
    const { requests: rs, origin: o, key: k } = latest.current;
    const size = map.getSize();
    if (size.x === 0 || size.y === 0 || fitted.current === k) return;
    fitted.current = k;
    // Programmatic moves are instant: an animated zoom still running when the map unmounts (route change,
    // List/Map tab) makes Leaflet throw in its transition-end handler.
    const animate = false;
    const pts: Array<[number, number]> = rs.map((r) => [r.lat, r.lon]);
    if (o) pts.push([o.lat, o.lon]);
    if (pts.length === 0) map.fitBounds(PILOT_BOUNDS, { padding: [12, 12], animate });
    else if (pts.length === 1) map.setView(pts[0]!, rs[0]?.location_precision === 'exact' ? 15 : 14, { animate });
    else map.fitBounds(pts, { padding: [44, 44], maxZoom: 15, animate });
  }, [map]);

  useEffect(() => fit(), [key, fit]);

  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
      fit();
    });
    ro.observe(map.getContainer());
    return () => ro.disconnect();
  }, [map, fit]);

  useEffect(() => {
    if (!focusRequest || focusToken === 0) return;
    map.invalidateSize({ animate: false });
    fitted.current = latest.current.key;
    map.setView([focusRequest.lat, focusRequest.lon], Math.max(map.getZoom(), 15), { animate: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusToken]);
  return null;
}

interface Props {
  requests: MapRequest[];
  origin?: Point | null;
  /** Legacy fixed height in px; prefer `size`, which uses responsive CSS heights. */
  height?: number;
  size?: 'queue' | 'panel';
  selectedId?: string | null;
  /** Increments each time "Show on map" is pressed, so the same request can be re-focused. */
  focusToken?: number;
  onSelect?: (id: string) => void;
  onViewRequest?: (id: string) => void;
  emptyLabel?: string;
}

/**
 * Colour-coded requests (same bands as the cards). Exact locations (verified volunteers) are dots with a
 * directions link; approximate ones (public) are shaded ~700 m areas, so the map never suggests more precision
 * than the API gave. The selected request gets a thicker dark outline, not just a colour change.
 */
export default function RequestMap({ requests, origin, height, size = 'panel', selectedId = null, focusToken = 0, onSelect, onViewRequest, emptyLabel }: Props) {
  const reduced = reducedMotion();
  const selected = requests.find((r) => r.id === selectedId);
  return (
    <div className={`map-wrap map-wrap--${size}`} style={height ? { height } : undefined}>
      <MapContainer
        center={DEFAULT_CENTER}
        zoom={DEFAULT_ZOOM}
        scrollWheelZoom={false}
        zoomAnimation={!reduced}
        fadeAnimation={!reduced}
        markerZoomAnimation={!reduced}
        style={{ height: '100%' }}
      >
        <TileLayer url={TILE_URL} attribution={TILE_ATTRIBUTION} />
        <ViewController requests={requests} origin={origin} focusRequest={selected} focusToken={focusToken} />
        {origin ? <CircleMarker center={[origin.lat, origin.lon]} radius={7} pathOptions={{ color: '#fff', fillColor: '#2563eb', fillOpacity: 1, weight: 3 }} /> : null}
        {requests.map((r) => {
          const band = priorityBand(r.score);
          const color = BAND_COLOR[band];
          const exact = r.location_precision === 'exact';
          const isSel = r.id === selectedId;
          const handlers = onSelect ? { click: () => onSelect(r.id) } : undefined;
          const popup = (
            <Popup>
              <div className="map-popup">
                <strong>{NEED_LABEL[r.need]} for {r.people} {r.people === 1 ? 'person' : 'people'}</strong>
                <span>
                  {r.place_text ? <>near {r.place_text} · </> : null}
                  {r.status === 'OPEN' ? <>{band} priority ({Math.round(r.score)})</> : r.status.toLowerCase()} · {timeAgo(r.created_at)}
                </span>
                {r.is_simulated ? <span className="tag tag-sim">SIMULATED</span> : null}
                {exact ? (
                  <a href={mapLink(r.lat, r.lon)} target="_blank" rel="noreferrer">Open exact location</a>
                ) : (
                  <span className="muted small">Approximate area. Verified volunteers see the exact spot.</span>
                )}
                {onViewRequest ? (
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => onViewRequest(r.id)}>View request</button>
                ) : null}
              </div>
            </Popup>
          );
          return exact ? (
            <CircleMarker
              key={r.id}
              center={[r.lat, r.lon]}
              radius={isSel ? 13 : 10}
              eventHandlers={handlers}
              pathOptions={{ color: isSel ? '#123c37' : '#ffffff', weight: isSel ? 4 : 2, fillColor: color, fillOpacity: 0.95 }}
            >
              {popup}
            </CircleMarker>
          ) : (
            <Circle
              key={r.id}
              center={[r.lat, r.lon]}
              radius={APPROX_RADIUS_M}
              eventHandlers={handlers}
              pathOptions={{ color: isSel ? '#123c37' : color, weight: isSel ? 3 : 1, fillColor: color, fillOpacity: isSel ? 0.42 : 0.28 }}
            >
              {popup}
            </Circle>
          );
        })}
      </MapContainer>
      {requests.length === 0 ? <div className="map-empty" role="status">{emptyLabel ?? 'No requests to show here'}</div> : null}
      <ul className="map-legend" aria-label="Map legend">
        {(Object.keys(BAND_COLOR) as Array<keyof typeof BAND_COLOR>).map((b) => (
          <li key={b}><span className="dot" style={{ background: BAND_COLOR[b] }} />{b}</li>
        ))}
        {requests.some((r) => r.location_precision !== 'exact') ? <li><span className="legend-area" /> approx. area</li> : null}
      </ul>
    </div>
  );
}
