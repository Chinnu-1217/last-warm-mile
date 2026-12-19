import 'leaflet/dist/leaflet.css';
import { useEffect } from 'react';
import { CircleMarker, MapContainer, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import { DEFAULT_CENTER, DEFAULT_ZOOM, TILE_ATTRIBUTION, TILE_URL } from './mapConfig';

export interface Pin { lat: number; lon: number }

function ClickToPin({ onPick }: { onPick: (p: Pin) => void }) {
  useMapEvents({ click: (e) => onPick({ lat: Number(e.latlng.lat.toFixed(5)), lon: Number(e.latlng.lng.toFixed(5)) }) });
  return null;
}

function FollowPin({ pin }: { pin: Pin | null }) {
  const map = useMap();
  useEffect(() => {
    if (pin && !map.getBounds().contains([pin.lat, pin.lon])) map.setView([pin.lat, pin.lon], Math.max(map.getZoom(), 16), { animate: false });
  }, [pin, map]);
  return null;
}

/** Tap the map to set where help is needed. Coordinates are rounded to 5 decimals (≈ 1 m). */
export default function PinPicker({ pin, onPick, height }: { pin: Pin | null; onPick: (p: Pin) => void; height?: number }) {
  return (
    <div className="map-wrap map-wrap--picker" style={height ? { height } : undefined}>
      <MapContainer center={pin ? [pin.lat, pin.lon] : DEFAULT_CENTER} zoom={pin ? 16 : DEFAULT_ZOOM} style={{ height: '100%', cursor: 'crosshair' }}>
        <TileLayer url={TILE_URL} attribution={TILE_ATTRIBUTION} />
        <ClickToPin onPick={onPick} />
        <FollowPin pin={pin} />
        {pin ? <CircleMarker center={[pin.lat, pin.lon]} radius={11} pathOptions={{ color: '#123c37', weight: 3, fillColor: '#c94414', fillOpacity: 0.95 }} /> : null}
      </MapContainer>
    </div>
  );
}
