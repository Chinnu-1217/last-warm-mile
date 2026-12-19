import { randomUUID } from 'node:crypto';
import { DeleteObjectCommand, HeadObjectCommand, type S3Client } from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import {
  DeleteTranscriptionJobCommand,
  GetTranscriptionJobCommand,
  StartTranscriptionJobCommand,
  type TranscribeClient,
} from '@aws-sdk/client-transcribe';

/** Voice reports (Phase 4, D-043). Audio lives only under this prefix, at most until transcription ends (or 1 day). */
export const VOICE_PREFIX = 'voice/';
export const MAX_AUDIO_BYTES = 1_000_000; // ≈ 60 s of Opus at the browser's default bitrate, with headroom
export const MIN_AUDIO_BYTES = 1_000;
export const UPLOAD_URL_TTL_S = 120;

/** Browser MediaRecorder types we accept → Transcribe MediaFormat + file extension. */
export const AUDIO_TYPES = {
  'audio/webm': { format: 'webm', ext: 'webm' },
  'audio/ogg': { format: 'ogg', ext: 'ogg' },
  'audio/mp4': { format: 'mp4', ext: 'm4a' },
} as const;
export type AudioType = keyof typeof AUDIO_TYPES;

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const isVoiceId = (id: string) => ID.test(id);
const jobName = (id: string) => `lwm-${id}`;

export interface UploadTicket {
  id: string;
  url: string;
  fields: Record<string, string>;
  max_bytes: number;
  expires_in: number;
}

export type TranscriptResult =
  | { status: 'IN_PROGRESS' }
  | { status: 'COMPLETED'; text: string; language: string | null }
  | { status: 'FAILED'; reason: string };

export class VoiceNotFoundError extends Error {}
export class VoiceInputError extends Error {}

export interface VoiceService {
  createUpload(type: AudioType): Promise<UploadTicket>;
  /** Starts transcription of an uploaded clip. Throws VoiceNotFoundError / VoiceInputError. */
  start(id: string): Promise<void>;
  /** On COMPLETED or FAILED, the audio and the Transcribe job (with its stored transcript) are deleted. */
  poll(id: string): Promise<TranscriptResult>;
}

/** Real implementation: private S3 bucket + Amazon Transcribe (batch). */
export class AwsVoiceService implements VoiceService {
  constructor(
    private readonly s3: S3Client,
    private readonly transcribe: TranscribeClient,
    private readonly bucket: string,
    private readonly fetchJson: (url: string) => Promise<unknown> = async (url) => (await fetch(url)).json(),
  ) {}

  private key(id: string, type: AudioType) {
    return `${VOICE_PREFIX}${id}.${AUDIO_TYPES[type].ext}`;
  }

  async createUpload(type: AudioType): Promise<UploadTicket> {
    const id = randomUUID();
    // Presigned POST (not PUT) so S3 itself enforces the size range and content type.
    const { url, fields } = await createPresignedPost(this.s3, {
      Bucket: this.bucket,
      Key: this.key(id, type),
      Conditions: [['content-length-range', MIN_AUDIO_BYTES, MAX_AUDIO_BYTES], ['eq', '$Content-Type', type]],
      Fields: { 'Content-Type': type },
      Expires: UPLOAD_URL_TTL_S,
    });
    return { id, url, fields, max_bytes: MAX_AUDIO_BYTES, expires_in: UPLOAD_URL_TTL_S };
  }

  private async findClip(id: string): Promise<{ key: string; type: AudioType } | null> {
    for (const type of Object.keys(AUDIO_TYPES) as AudioType[]) {
      const key = this.key(id, type);
      try {
        const head = await this.s3.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
        if ((head.ContentLength ?? 0) > MAX_AUDIO_BYTES) throw new VoiceInputError('Recording too large');
        return { key, type };
      } catch (err) {
        if (err instanceof VoiceInputError) throw err;
        const code = (err as { name?: string; $metadata?: { httpStatusCode?: number } });
        if (code.name === 'NotFound' || code.$metadata?.httpStatusCode === 404) continue;
        throw err;
      }
    }
    return null;
  }

  private async deleteAudio(key: string) {
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key })).catch((err) => {
      console.error(JSON.stringify({ msg: 'voice audio delete failed (lifecycle removes it within 1 day)', key, error: String(err) }));
    });
  }

  async start(id: string): Promise<void> {
    const clip = await this.findClip(id);
    if (!clip) throw new VoiceNotFoundError('Recording not found or already used');
    try {
      await this.transcribe.send(
        new StartTranscriptionJobCommand({
          TranscriptionJobName: jobName(id),
          Media: { MediaFileUri: `s3://${this.bucket}/${clip.key}` },
          MediaFormat: AUDIO_TYPES[clip.type].format,
          // Reports come in Hindi, Indian English or a mix; Transcribe picks the closer one.
          IdentifyLanguage: true,
          LanguageOptions: ['hi-IN', 'en-IN'],
          // No OutputBucketName: the transcript stays in Transcribe's own storage until we delete the job.
        }),
      );
    } catch (err) {
      if ((err as { name?: string }).name === 'ConflictException') return; // already started (retry/double tap)
      await this.deleteAudio(clip.key);
      throw err;
    }
  }

  async poll(id: string): Promise<TranscriptResult> {
    let job;
    try {
      job = (await this.transcribe.send(new GetTranscriptionJobCommand({ TranscriptionJobName: jobName(id) }))).TranscriptionJob;
    } catch (err) {
      if ((err as { name?: string }).name === 'BadRequestException') throw new VoiceNotFoundError('Transcription not found (it may have finished and been deleted)');
      throw err;
    }
    const status = job?.TranscriptionJobStatus;
    if (status === 'QUEUED' || status === 'IN_PROGRESS' || !status) return { status: 'IN_PROGRESS' };

    const mediaUri = job?.Media?.MediaFileUri ?? '';
    const prefix = `s3://${this.bucket}/${VOICE_PREFIX}`;
    const cleanup = async () => {
      if (mediaUri.startsWith(prefix)) await this.deleteAudio(mediaUri.slice(`s3://${this.bucket}/`.length));
      await this.transcribe.send(new DeleteTranscriptionJobCommand({ TranscriptionJobName: jobName(id) })).catch((err) => {
        console.error(JSON.stringify({ msg: 'transcription job delete failed', id, error: String(err) }));
      });
    };

    if (status === 'FAILED') {
      await cleanup();
      return { status: 'FAILED', reason: job?.FailureReason ?? 'Transcription failed' };
    }
    let text = '';
    try {
      const uri = job?.Transcript?.TranscriptFileUri;
      const body = uri ? ((await this.fetchJson(uri)) as { results?: { transcripts?: Array<{ transcript?: string }> } }) : null;
      text = (body?.results?.transcripts ?? []).map((t) => t.transcript ?? '').join(' ').trim();
    } finally {
      await cleanup(); // audio + job are deleted even if reading the transcript failed
    }
    return { status: 'COMPLETED', text: text.slice(0, 1000), language: job?.LanguageCode ?? null };
  }
}
