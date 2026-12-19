import { lazy, Suspense, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import ScoreBreakdown from '../components/ScoreBreakdown';
import VoiceRecorder from '../components/VoiceRecorder';
import { ErrorBox, Spinner } from '../components/StatusMessage';
import { ApiError, submitReport } from '../lib/api';
import { NEED_LABEL } from '../lib/format';
import type { CreatedReport, IngestOutcome } from '../lib/types';
import { useGeolocation } from '../lib/useGeolocation';

const PinPicker = lazy(() => import('../components/map/PinPicker'));

const EXAMPLES = [
  '2 log station gate ke paas, kambal nahi hai',
  'An old man shivering outside City Hospital, needs a blanket urgently',
  'teen bachche Dashashwamedh ghat ke paas, bahut thand hai',
];
const MAX = 1000;

export default function ReportPage() {
  const geo = useGeolocation();
  const [text, setText] = useState('');
  const [manual, setManual] = useState({ lat: '', lon: '' });
  const [useManual, setUseManual] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [result, setResult] = useState<CreatedReport | null>(null);
  const [outcome, setOutcome] = useState<IngestOutcome>('new');

  const manualCoords = (() => {
    const lat = Number(manual.lat);
    const lon = Number(manual.lon);
    if (manual.lat === '' || manual.lon === '' || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    return { lat, lon };
  })();
  const coords = useManual ? manualCoords : geo.coords;
  const textOk = text.trim().length >= 5 && text.length <= MAX;
  // Location is optional: without it the server looks up the place named in the report (Phase 2.2).
  const manualInvalid = useManual && (manual.lat !== '' || manual.lon !== '') && manualCoords === null;
  const canSubmit = textOk && !manualInvalid && !submitting;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await submitReport({ text: text.trim(), ...(coords ?? {}) });
      setResult(res.request);
      setOutcome(res.outcome ?? 'new');
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'Unexpected error'));
    } finally {
      setSubmitting(false);
    }
  }

  if (result) {
    return (
      <section className="card">
        <h1>Thank you. The report has been received.</h1>
        {outcome === 'new' ? (
          <p className="lead">Here is what we understood. Volunteers now see it in the ranked list.</p>
        ) : outcome === 'merged' ? (
          <p className="lead">
            Someone already reported people needing help here. We added your report to it ({result.reports_count ?? 2} reports
            now), which raises its priority. Here is the combined request.
          </p>
        ) : (
          <p className="lead">This report was already received for this spot, so it was not counted twice. Volunteers already see it.</p>
        )}
        <dl className="facts">
          <div><dt>Need</dt><dd>{NEED_LABEL[result.need]}</dd></div>
          <div><dt>People</dt><dd>{result.people}</dd></div>
          <div><dt>Place</dt><dd>{result.place_text ?? <span className="muted">not mentioned</span>}</dd></div>
          <div><dt>Location</dt><dd>{result.location_source === 'geocoded' ? 'found from the place name (approximate)' : 'from your device / coordinates'}</dd></div>
          <div><dt>Temperature</dt><dd>{result.temp_c === null ? <span className="muted">unavailable</span> : `${result.temp_c.toFixed(1)}°C`}</dd></div>
          <div><dt>Priority</dt><dd><strong>{Math.round(result.score)}</strong> · {result.reason}</dd></div>
        </dl>
        <ScoreBreakdown breakdown={result.score_breakdown} score={result.score} />
        <p className="muted small">Understood by: {result.extraction_method === 'bedrock' ? 'AI (Amazon Bedrock)' : 'rule-based parser'}.</p>
        <div className="hero-actions">
          <button className="btn btn-primary" onClick={() => { setResult(null); setText(''); }}>Report another</button>
          <Link to="/requests" className="btn btn-ghost">See ranked list</Link>
        </div>
      </section>
    );
  }

  return (
    <section className="card">
      <h1>Report someone who needs help</h1>
      <p className="muted">No login needed. Please do not include names or photos of the people you saw.</p>

      <form onSubmit={onSubmit} noValidate>
        <label htmlFor="report-text" className="label">What did you see?</label>
        <textarea
          id="report-text"
          rows={4}
          maxLength={MAX}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="e.g. 2 log station gate ke paas, kambal nahi hai"
        />
        <div className="row-between small muted">
          <span>Hindi, English or Hinglish is fine, typed or spoken.</span>
          <span>{text.length}/{MAX}</span>
        </div>
        <VoiceRecorder onTranscript={(t) => setText((cur) => (cur.trim() ? `${cur.trim()} ${t}` : t).slice(0, MAX))} />
        <div className="examples">
          {EXAMPLES.map((ex) => (
            <button type="button" key={ex} className="chip" onClick={() => setText(ex)}>{ex}</button>
          ))}
        </div>

        <fieldset className="location">
          <legend className="label">Where? <span className="muted small">(recommended)</span></legend>
          {!useManual ? (
            <div className="row">
              <button type="button" className="btn btn-ghost" onClick={geo.locate} disabled={geo.status === 'locating'}>
                📍 {geo.status === 'ready' ? 'Update my location' : 'Use my current location'}
              </button>
              {geo.status === 'locating' ? <Spinner label="Finding you…" /> : null}
              {geo.coords ? <span className="muted small">Location set ({geo.coords.lat.toFixed(4)}, {geo.coords.lon.toFixed(4)})</span> : null}
            </div>
          ) : (
            <>
            <Suspense fallback={<Spinner label="Loading map…" />}>
              <PinPicker
                pin={manualCoords}
                onPick={(p) => setManual({ lat: String(p.lat), lon: String(p.lon) })}
              />
            </Suspense>
            <p className="muted small">Tap the map where help is needed, or type coordinates.</p>
            <div className="row">
              <input aria-label="Latitude" inputMode="decimal" placeholder="Latitude e.g. 25.3176" value={manual.lat} onChange={(e) => setManual((m) => ({ ...m, lat: e.target.value }))} />
              <input aria-label="Longitude" inputMode="decimal" placeholder="Longitude e.g. 82.9739" value={manual.lon} onChange={(e) => setManual((m) => ({ ...m, lon: e.target.value }))} />
            </div>
            </>
          )}
          {geo.error && !useManual ? <p className="field-error">{geo.error} You can enter coordinates instead.</p> : null}
          <button type="button" className="link-btn small" onClick={() => setUseManual((v) => !v)}>
            {useManual ? 'Use my device location instead' : 'Pick on a map or enter coordinates manually'}
          </button>
          {manualInvalid ? <p className="field-error">Enter a valid latitude (−90 to 90) and longitude (−180 to 180).</p> : null}
          <p className="muted small">
            No location? We'll try to find the place you describe (e.g. "station gate"). Sharing your location is more accurate.
          </p>
        </fieldset>

        {error ? (
          <ErrorBox title={error.message}>
            {error.status === 422 ? (
              <p>Tap “Use my current location” or enter coordinates, then send again. Your text is kept.</p>
            ) : error.details.length ? (
              <ul>{error.details.map((d) => <li key={d}>{d}</li>)}</ul>
            ) : null}
          </ErrorBox>
        ) : null}

        <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={!canSubmit}>
          {submitting ? 'Sending…' : 'Send report'}
        </button>
        {!coords && textOk ? <p className="muted small center">No location added: we'll look up the place named in your report.</p> : null}
      </form>
    </section>
  );
}
