import { useCallback, useState } from 'react';

export interface Coords { lat: number; lon: number }
type State = { status: 'idle' | 'locating' | 'ready' | 'error'; coords: Coords | null; error: string | null };

/** Browser geolocation with explicit user action (never requested automatically). */
export function useGeolocation() {
  const [state, setState] = useState<State>({ status: 'idle', coords: null, error: null });

  const locate = useCallback(() => {
    if (!('geolocation' in navigator)) {
      setState({ status: 'error', coords: null, error: 'Location is not available in this browser.' });
      return;
    }
    setState((s) => ({ ...s, status: 'locating', error: null }));
    navigator.geolocation.getCurrentPosition(
      (pos) => setState({ status: 'ready', coords: { lat: pos.coords.latitude, lon: pos.coords.longitude }, error: null }),
      (err) => setState({ status: 'error', coords: null, error: err.code === err.PERMISSION_DENIED ? 'Location permission was denied.' : 'Could not get your location.' }),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  }, []);

  return { ...state, locate };
}
