import { lazy, Suspense, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/Icon';
import ScoreBreakdown from '../components/ScoreBreakdown';
import VoiceRecorder from '../components/VoiceRecorder';
import { ErrorBox, Spinner } from '../components/StatusMessage';
import { ApiError, submitReport } from '../lib/api';
import { NEED_LABEL } from '../lib/format';
import { useIdentity } from '../lib/identity';
import { inPilot, PILOT } from '../lib/serviceArea';
import type { CreatedReport, IngestOutcome } from '../lib/types';
import { useGeolocation } from '../lib/useGeolocation';

const PinPicker = lazy(() => import('../components/map/PinPicker'));

const EXAMPLES = [
  '2 log station gate ke paas, kambal nahi hai',
  'An old man shivering outside City Hospital, needs a blanket urgently',
  'teen bachche Dashashwamedh ghat ke paas, bahut thand hai',
];
const MAX = 1000;

/**
 * Anonymous report. The outer component keys the form so "Report another" starts with a fresh form,
 * including a cleared device location and map pin (the location hook lives inside the form).
 */
export default function ReportPage() {
  const [formKey, setFormKey] = useState(0);
  const [receipt, setReceipt] = useState<{ request: CreatedReport; outcome: IngestOutcome } | null>(null);

  if (receipt) {
    return (
      <Receipt
        result={receipt.request}
        outcome={receipt.outcome}
        onAnother={() => {
          setReceipt(null);
          setFormKey((k) => k + 1);
        }}
      />
    );
  }
  return <ReportForm key={formKey} onDone={(request, outcome) => setReceipt({ request, outcome })} />;
}

type LocMode = 'none' | 'device' | 'map';

function ReportForm({ onDone }: { onDone: (r: CreatedReport, o: IngestOutcome) => void }) {
  const geo = useGeolocation();
  const [text, setText] = useState('');
  const [manual, setManual] = useState({ lat: '', lon: '' });
  const [mode, setMode] = useState<LocMode>('none');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const manualCoords = (() => {
    const lat = Number(manual.lat);
    const lon = Number(manual.lon);
    if (manual.lat === '' || manual.lon === '' || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    return { lat, lon };
  })();
  const coords = mode === 'map' ? manualCoords : mode === 'device' ? geo.coords : null;
  const textOk = text.trim().length >= 5 && text.length <= MAX;
  // Location is optional: without it the server looks up the place named in the report (Phase 2.2).
  const manualInvalid = mode === 'map' && (manual.lat !== '' || manual.lon !== '') && manualCoords === null;
  // An explicitly chosen point outside the pilot must be changed or cleared; it is never moved automatically.
  const outside = coords !== null && !inPilot(coords);
  const canSubmit = textOk && !manualInvalid && !outside && !submitting;

  function pickDevice() {
    setMode('device');
    geo.locate();
  }
  function chooseOnMap(openAdvanced = false) {
    setMode('map');
    if (openAdvanced) setAdvancedOpen(true);
  }
  function clearLocation() {
    setMode('none');
    setManual({ lat: '', lon: '' });
    setAdvancedOpen(false);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await submitReport({ text: text.trim(), ...(coords ?? {}) });
      onDone(res.request, res.outcome ?? 'new');
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'Unexpected error'));
      setSubmitting(false);
    }
  }

  return (
    <div className="page page--form">
      <p className="kicker"><Icon name="snowflake" /> {PILOT.name} winter relief</p>
      <h1>What did you see?</h1>
      <p className="lead">Tell us who needs help and where. No sign-in needed. Volunteers nearby will see the request.</p>

      <form className="card report-form" onSubmit={onSubmit} noValidate>
        <label htmlFor="report-text" className="label" style={{ marginTop: 0 }}>Describe the need</label>
        <textarea
          id="report-text"
          rows={4}
          maxLength={MAX}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Assi Ghat par do logon ko kambal chahiye."
          aria-describedby="report-text-hint report-privacy"
        />
        <div className="row-between small muted" id="report-text-hint">
          <span>Hindi, English or Hinglish. Typed or spoken.</span>
          <span aria-label={`${text.length} of ${MAX} characters`}>{text.length}/{MAX}</span>
        </div>
        <p className="privacy-note" id="report-privacy"><Icon name="shield-check" /> Please don’t include names or photos. Describe the place and what is needed.</p>

        <VoiceRecorder onTranscript={(t) => setText((cur) => (cur.trim() ? `${cur.trim()} ${t}` : t).slice(0, MAX))} />

        <div className="examples" aria-label="Example reports">
          <span className="examples-label">Examples:</span>
          {EXAMPLES.map((ex) => (
            <button type="button" key={ex} className="chip" onClick={() => setText(ex)}>{ex}</button>
          ))}
        </div>

        <fieldset className="location">
          <legend className="label">Where is help needed? <span className="muted small">(recommended)</span></legend>
          <div className="loc-actions">
            <button type="button" className={`btn ${mode === 'device' ? 'btn-dark' : 'btn-ghost'}`} onClick={pickDevice} disabled={geo.status === 'locating'} aria-pressed={mode === 'device'}>
              <Icon name="locate" /> {geo.status === 'locating' ? 'Finding you…' : mode === 'device' && geo.coords ? 'Update my location' : 'Use current location'}
            </button>
            <button type="button" className={`btn ${mode === 'map' ? 'btn-dark' : 'btn-ghost'}`} onClick={() => chooseOnMap()} aria-pressed={mode === 'map'}>
              <Icon name="map" /> Choose on map
            </button>
          </div>

          {mode === 'device' && geo.status === 'locating' ? <Spinner label="Finding your location…" /> : null}
          {mode === 'device' && geo.coords && !outside ? (
            <div className="loc-status">
              <Icon name="check-circle" />
              <span className="grow">Using your current location ({geo.coords.lat.toFixed(4)}, {geo.coords.lon.toFixed(4)}). Only volunteers see it exactly.</span>
              <button type="button" className="link-btn small" onClick={clearLocation}>Clear location</button>
            </div>
          ) : null}
          {mode === 'device' && geo.error ? (
            <p className="field-error"><Icon name="alert" /> {geo.error} Choose the spot on the map instead, or just name the place in your report.</p>
          ) : null}

          {mode === 'map' ? (
            <>
              <Suspense fallback={<Spinner label="Loading map…" />}>
                <PinPicker pin={manualCoords} onPick={(p) => setManual({ lat: String(p.lat), lon: String(p.lon) })} />
              </Suspense>
              <div className="loc-status">
                <Icon name={manualCoords ? 'check-circle' : 'map-pin'} />
                <span className="grow">
                  {manualCoords && !outside
                    ? `Pin set where help is needed (${manualCoords.lat.toFixed(4)}, ${manualCoords.lon.toFixed(4)}).`
                    : 'Tap the map where you saw the person.'}
                </span>
                <button type="button" className="link-btn small" onClick={clearLocation}>Clear location</button>
              </div>
              <details className="advanced" open={advancedOpen} onToggle={(e) => setAdvancedOpen(e.currentTarget.open)}>
                <summary>Advanced: type coordinates</summary>
                <div className="row">
                  <input aria-label="Latitude" inputMode="decimal" placeholder="Latitude e.g. 25.3176" value={manual.lat} onChange={(e) => setManual((m) => ({ ...m, lat: e.target.value }))} />
                  <input aria-label="Longitude" inputMode="decimal" placeholder="Longitude e.g. 82.9739" value={manual.lon} onChange={(e) => setManual((m) => ({ ...m, lon: e.target.value }))} />
                </div>
              </details>
            </>
          ) : (
            <button type="button" className="link-btn small" onClick={() => chooseOnMap(true)}>Enter coordinates manually</button>
          )}

          {manualInvalid ? <p className="field-error"><Icon name="alert" /> Enter a valid latitude (−90 to 90) and longitude (−180 to 180).</p> : null}
          {outside ? (
            <div className="warn-box" role="alert">
              <span className="box-head"><Icon name="map-pin" /> This pilot covers {PILOT.name}. Choose where you saw the person.</span>
              <span>The selected point is outside the {PILOT.name} pilot area. If you are elsewhere, pick the spot on the map or describe the landmark in your report.</span>
              <span className="row">
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => { setManual({ lat: '', lon: '' }); chooseOnMap(); }}><Icon name="map" /> Choose on map</button>
                <button type="button" className="btn btn-sm btn-quiet" onClick={clearLocation}>Clear location</button>
              </span>
            </div>
          ) : null}
          {mode === 'none' ? (
            <p className="hint">No location? We’ll look up the place you name, like “Assi Ghat”. A pin is more accurate.</p>
          ) : null}
        </fieldset>

        {error ? (
          <ErrorBox title={error.message}>
            {error.status === 422 ? (
              <p>Choose the spot on the map or use your current location, then send again. Your text is kept.</p>
            ) : error.details.length ? (
              <ul>{error.details.map((d) => <li key={d}>{d}</li>)}</ul>
            ) : null}
          </ErrorBox>
        ) : null}

        <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={!canSubmit}>
          {submitting ? <><span className="spinner" aria-hidden /> Sending…</> : <><Icon name="arrow-right" /> Send report</>}
        </button>
        {!coords && textOk && !outside ? <p className="submit-note">No location added: we’ll look up the place named in your report.</p> : null}
        {!textOk && text.trim().length > 0 ? <p className="submit-note">Add a few more words (at least 5 characters).</p> : null}
      </form>
    </div>
  );
}

const OUTCOME_COPY: Record<IngestOutcome, string> = {
  new: 'Report received. Volunteers can now see the request.',
  merged: 'We added your report to an existing request.',
  repeat: 'This report was already received. It wasn’t counted twice.',
};

function Receipt({ result, outcome, onAnother }: { result: CreatedReport; outcome: IngestOutcome; onAnother: () => void }) {
  const { identity } = useIdentity();
  return (
    <div className="page page--form">
      <section className="card receipt" aria-labelledby="receipt-title">
        <div className="receipt-head">
          <span className="success-mark"><Icon name="check" /></span>
          <div>
            <p className="kicker">Thank you. The report has been received.</p>
            <h1 id="receipt-title" tabIndex={-1}>{OUTCOME_COPY[outcome]}</h1>
            {outcome === 'merged' ? (
              <p className="muted">Someone already reported this need nearby. It now has {result.reports_count ?? 2} independent reports, which raises its priority.</p>
            ) : outcome === 'repeat' ? (
              <p className="muted">Volunteers already see this request.</p>
            ) : null}
          </div>
        </div>

        <dl className="facts">
          <div><dt>Need</dt><dd>{NEED_LABEL[result.need]}</dd></div>
          <div><dt>People</dt><dd>{result.people}</dd></div>
          <div><dt>Place</dt><dd>{result.place_text ?? <span className="muted">not mentioned</span>}</dd></div>
          <div><dt>Location</dt><dd>{result.location_source === 'geocoded' ? 'Found from the place name (approximate)' : 'From your device or the map pin'}</dd></div>
        </dl>

        <details className="why" open>
          <summary><Icon name="info" /> How we understood this report <Icon name="chevron-down" className="chev" /></summary>
          <div className="why-body">
            <div className="why-score">
              <strong>{Math.round(result.score)}</strong>
              <span className="muted">priority score · {result.reason}</span>
            </div>
            <ScoreBreakdown breakdown={result.score_breakdown} score={result.score} />
            <dl className="facts" style={{ margin: 0 }}>
              <div><dt>Temperature</dt><dd>{result.temp_c === null ? <span className="muted">unavailable</span> : `${result.temp_c.toFixed(1)}°C`}</dd></div>
              <div>
                <dt>Understood by</dt>
                <dd>{result.extraction_method === 'bedrock' ? 'AI (Amazon Bedrock)' : 'Rule-based parser (fallback, no AI)'}</dd>
              </div>
              {result.urgency_words.length ? <div><dt>Urgent words</dt><dd>{result.urgency_words.join(', ')}</dd></div> : null}
            </dl>
          </div>
        </details>

        <p className="privacy-note"><Icon name="info" /> This confirms we received your report. It does not mean a volunteer has claimed it yet.</p>
        <div className="hero-actions" style={{ marginTop: '1.25rem' }}>
          <button className="btn btn-primary" onClick={onAnother}><Icon name="message" /> Report another</button>
          {identity ? (
            <Link to="/requests" className="btn btn-ghost"><Icon name="ranking" /> Find requests</Link>
          ) : (
            <Link to="/" className="btn btn-ghost"><Icon name="arrow-left" /> Back home</Link>
          )}
        </div>
      </section>
    </div>
  );
}
