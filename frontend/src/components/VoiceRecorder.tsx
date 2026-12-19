import { useEffect, useId, useRef, useState } from 'react';
import { ApiError, getTranscription, requestVoiceUpload, startTranscription, uploadVoice, type AudioType } from '../lib/api';
import { pickAudioType } from '../lib/audio';
import Icon from './Icon';

export const MAX_SECONDS = 60;
const POLL_MS = 2000;
const POLL_TIMEOUT_MS = 120_000;

type Phase = 'idle' | 'recording' | 'uploading' | 'transcribing' | 'error';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Record → upload to the private bucket → Amazon Transcribe → the text is handed back for the reporter to
 * check and edit. The audio is deleted on the server as soon as transcription ends (D-043).
 */
export default function VoiceRecorder({ onTranscript }: { onTranscript: (text: string) => void }) {
  const supported = typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';
  const [phase, setPhase] = useState<Phase>('idle');
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const cancelled = useRef(false);
  const noteId = useId();

  useEffect(() => {
    cancelled.current = false; // reset on (re)mount: StrictMode mounts, unmounts and mounts again in dev
    return () => {
      cancelled.current = true;
      window.clearInterval(timer.current);
      recorder.current?.stream.getTracks().forEach((t) => t.stop());
    };
  }, []);

  if (!supported) return null;

  async function transcribe(blob: Blob, type: AudioType) {
    try {
      setPhase('uploading');
      const ticket = await requestVoiceUpload(type);
      await uploadVoice(ticket, new Blob([blob], { type }));
      setPhase('transcribing');
      await startTranscription(ticket.id);
      const deadline = Date.now() + POLL_TIMEOUT_MS;
      while (!cancelled.current && Date.now() < deadline) {
        await sleep(POLL_MS);
        const s = await getTranscription(ticket.id);
        if (s.status === 'COMPLETED') {
          if (!s.text) throw new ApiError(422, "We couldn't hear any words. Please try again closer to the phone, or type.");
          onTranscript(s.text);
          setPhase('idle');
          return;
        }
        if (s.status === 'FAILED') throw new ApiError(422, "We couldn't understand the recording. Please try again or type.");
      }
      if (!cancelled.current) throw new ApiError(504, 'Transcription is taking too long. Please type your report.');
    } catch (err) {
      if (cancelled.current) return;
      setError(err instanceof ApiError ? err.message : 'Voice report failed. Please type your report.');
      setPhase('error');
    }
  }

  async function start() {
    setError(null);
    const choice = pickAudioType((t) => MediaRecorder.isTypeSupported(t));
    if (!choice) {
      setError('This browser cannot record in a supported format. Please type your report.');
      setPhase('error');
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setError('Microphone permission was denied. You can type your report instead.');
      setPhase('error');
      return;
    }
    const chunks: Blob[] = [];
    const rec = new MediaRecorder(stream, { mimeType: choice.mime });
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      window.clearInterval(timer.current);
      if (!cancelled.current) void transcribe(new Blob(chunks, { type: choice.type }), choice.type);
    };
    recorder.current = rec;
    rec.start();
    setSeconds(0);
    setPhase('recording');
    const began = Date.now();
    timer.current = window.setInterval(() => {
      const s = Math.floor((Date.now() - began) / 1000);
      setSeconds(s);
      if (s >= MAX_SECONDS && rec.state === 'recording') rec.stop();
    }, 250);
  }

  function stop() {
    if (recorder.current?.state === 'recording') recorder.current.stop();
  }

  const busy = phase === 'uploading' || phase === 'transcribing';
  return (
    <div className="voice" aria-busy={busy || undefined}>
      <div className="voice-row">
        {phase === 'recording' ? (
          <button type="button" className="btn voice-rec" onClick={stop} aria-describedby={noteId}>
            <Icon name="stop" /> Stop recording
          </button>
        ) : (
          <button type="button" className="btn btn-ghost" onClick={() => void start()} disabled={busy} aria-describedby={noteId}>
            <Icon name="mic" /> {phase === 'error' ? 'Speak instead: try again' : 'Speak instead'}
          </button>
        )}
        <span className="voice-state" aria-live="polite">
          {phase === 'recording' ? (
            <><span className="rec-dot" aria-hidden /> Recording · {MAX_SECONDS - seconds}s left</>
          ) : phase === 'uploading' ? (
            <><span className="spinner" aria-hidden /> Uploading…</>
          ) : phase === 'transcribing' ? (
            <><span className="spinner" aria-hidden /> Turning speech into text…</>
          ) : (
            <span className="muted">Hindi or English, up to {MAX_SECONDS} seconds</span>
          )}
        </span>
      </div>
      {error ? <p className="field-error" role="alert"><Icon name="alert" /> {error}</p> : null}
      <p className="muted small" id={noteId}>
        The audio is deleted as soon as it is turned into text, and you can correct the text before sending. Please don’t say
        anyone’s name.
      </p>
    </div>
  );
}
