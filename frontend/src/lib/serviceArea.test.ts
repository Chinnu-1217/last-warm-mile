import { expect, it } from 'vitest';
import { inPilot, keepSelection, pilotQueue, sameOrigin } from './serviceArea';
const p = { lat: 25.31, lon: 83.01 };
const remote = { lat: 17.4, lon: 78.5 };
const rows = [5, 0, 10, null, 12].map(distance_km => ({ ...p, distance_km }));
it('checks the inclusive pilot boundary and coordinate order', () => {
  expect(inPilot({lat:25.2,lon:82.85})).toBe(true);
  expect(inPilot({lat:25.45,lon:83.1})).toBe(true);
  expect(inPilot({lat:p.lon,lon:p.lat})).toBe(false);
  expect(inPilot({...p,lat:NaN})).toBe(false);
});
it('preserves urgency order and accepts zero and inclusive radii', () => {
  expect(pilotQueue(rows,'5km',p,true).visible).toEqual(rows.slice(0,2));
  expect(pilotQueue(rows,'10km',p,true).visible).toEqual(rows.slice(0,3));
});
it('uses the city for denied, stale and remote origins', () => {
  for (const o of [null,remote]) {
    expect(pilotQueue(rows,'5km',o,true).visible).toEqual(rows);
    expect(pilotQueue(rows,'5km',o,true).origin).toBeNull();
  }
  expect(pilotQueue(rows,'10km',p,false).effective).toBe('city');
});
it('keeps distant and uncertain edge cases for separate review', () => {
  const out = {...remote,distance_km:1};
  const edge = {...p,lat:25.20,distance_km:null,location_precision:'approximate' as const};
  expect(pilotQueue([...rows,out,edge],'city',null,false).review).toEqual([out,edge]);
});

it('rejects swapped axes, infinities and points just outside each edge', () => {
  expect(inPilot({ lat: 83.01, lon: 25.31 })).toBe(false);
  expect(inPilot({ lat: Infinity, lon: 83 })).toBe(false);
  expect(inPilot({ lat: 25.1999, lon: 83 })).toBe(false);
  expect(inPilot({ lat: 25.4501, lon: 83 })).toBe(false);
  expect(inPilot({ lat: 25.3, lon: 82.8499 })).toBe(false);
  expect(inPilot({ lat: 25.3, lon: 83.1001 })).toBe(false);
});
it('never uses a remote GPS origin for the map and never reorders the server ranking', () => {
  const ranked = [{ ...p, id: 'b', distance_km: 3 }, { ...p, id: 'a', distance_km: 1 }, { lat: 28.6, lon: 77.2, id: 'delhi', distance_km: 0 }];
  const view = pilotQueue(ranked, '10km', remote, true);
  expect(view.origin).toBeNull();
  expect(view.effective).toBe('city');
  expect(view.visible.map((r) => r.id)).toEqual(['b', 'a']);
  expect(view.review.map((r) => r.id)).toEqual(['delhi']);
  expect(pilotQueue(ranked, '5km', p, true).visible.map((r) => r.id)).toEqual(['b', 'a']);
});
it('treats zero as a distance and null as unknown inside a radius', () => {
  const rows2 = [{ ...p, distance_km: 0 }, { ...p, distance_km: null }, { ...p, distance_km: -1 }, { ...p, distance_km: NaN }];
  expect(pilotQueue(rows2, '5km', p, true).visible).toEqual([rows2[0]]);
});
it('keeps exact points near an edge local but sends approximate ones to review', () => {
  const exact = { lat: 25.201, lon: 83.0, distance_km: null, location_precision: 'exact' as const };
  const approx = { ...exact, location_precision: 'approximate' as const };
  const view = pilotQueue([exact, approx], 'city', null, false);
  expect(view.visible).toEqual([exact]);
  expect(view.review).toEqual([approx]);
});
it('matches origins only on identical coordinates', () => {
  expect(sameOrigin(p, { ...p })).toBe(true);
  expect(sameOrigin(p, { lat: p.lat, lon: 83.02 })).toBe(false);
  expect(sameOrigin(null, p)).toBe(false);
});
it('clears a stale selection after a refresh removes the request', () => {
  expect(keepSelection('a', [{ id: 'a' }, { id: 'b' }])).toBe('a');
  expect(keepSelection('gone', [{ id: 'a' }])).toBeNull();
  expect(keepSelection(null, [{ id: 'a' }])).toBeNull();
});
