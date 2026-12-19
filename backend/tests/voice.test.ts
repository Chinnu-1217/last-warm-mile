import { S3Client } from '@aws-sdk/client-s3';
import type { TranscribeClient } from '@aws-sdk/client-transcribe';
import { describe, expect, it } from 'vitest';
import { makeVoiceHandler } from '../src/handlers/voice.js';
import type { HttpEvent } from '../src/lib/http.js';
import { MemoryDailyBudget } from '../src/services/bedrockBudget.js';
import { AwsVoiceService, MAX_AUDIO_BYTES, type TranscriptResult, type VoiceService } from '../src/services/voice.js';

const ID = '3f1c2a4e-1b2c-4d5e-8f90-1234567890ab';
function ev(method: string, path: string, body?: unknown, id?: string): HttpEvent {
  return { rawPath: path, headers: {}, body: body === undefined ? undefined : JSON.stringify(body), pathParameters: id ? { id } : undefined, requestContext: { http: { method } } } as unknown as HttpEvent;
}

class FakeVoice implements VoiceService {
  started: string[] = [];
  next: TranscriptResult = { status: 'IN_PROGRESS' };
  async createUpload() { return { id: ID, url: 'https://bucket.s3', fields: { key: 'voice/x.webm' }, max_bytes: 1, expires_in: 120 }; }
  async start(id: string) { this.started.push(id); }
  async poll() { return this.next; }
}

describe('voice handler', () => {
  it('503 when voice is not configured (local dev)', async () => {
    const h = makeVoiceHandler(() => ({ voice: null, budget: new MemoryDailyBudget(5) }));
    expect((await h(ev('POST', '/voice/upload', { type: 'audio/webm' }))).statusCode).toBe(503);
  });

  it('upload → transcribe → poll; validates types and ids', async () => {
    const voice = new FakeVoice();
    const h = makeVoiceHandler(() => ({ voice, budget: new MemoryDailyBudget(5) }));
    expect((await h(ev('POST', '/voice/upload', { type: 'audio/webm' }))).statusCode).toBe(200);
    expect((await h(ev('POST', '/voice/upload', { type: 'video/mp4' }))).statusCode).toBe(400);
    expect((await h(ev('POST', '/voice/transcribe', { id: 'nope' }))).statusCode).toBe(400);
    expect((await h(ev('POST', '/voice/transcribe', { id: ID }))).statusCode).toBe(202);
    expect(voice.started).toEqual([ID]);
    expect(JSON.parse((await h(ev('GET', `/voice/transcribe/${ID}`, undefined, ID))).body!).status).toBe('IN_PROGRESS');
    voice.next = { status: 'COMPLETED', text: 'do log ghat ke paas', language: 'hi-IN' };
    expect(JSON.parse((await h(ev('GET', `/voice/transcribe/${ID}`, undefined, ID))).body!)).toMatchObject({ status: 'COMPLETED', text: 'do log ghat ke paas' });
    expect((await h(ev('GET', '/voice/transcribe/x', undefined, '../x'))).statusCode).toBe(400);
  });

  it('daily cap: past the limit, transcription is refused with 429 (no Transcribe call)', async () => {
    const voice = new FakeVoice();
    const budget = new MemoryDailyBudget(1);
    const h = makeVoiceHandler(() => ({ voice, budget }));
    expect((await h(ev('POST', '/voice/transcribe', { id: ID }))).statusCode).toBe(202);
    const res = await h(ev('POST', '/voice/transcribe', { id: ID }));
    expect(res.statusCode).toBe(429);
    expect(voice.started).toHaveLength(1);
  });
});

/** Records commands by class name and answers from a script. */
function fakeClient(answers: Record<string, (input: Record<string, unknown>) => unknown>) {
  const calls: Array<{ name: string; input: Record<string, unknown> }> = [];
  const client = {
    send: async (cmd: { constructor: { name: string }; input: Record<string, unknown> }) => {
      const name = cmd.constructor.name;
      calls.push({ name, input: cmd.input });
      const a = answers[name];
      if (!a) throw new Error(`unexpected ${name}`);
      return a(cmd.input);
    },
  };
  return { client, calls };
}

describe('AwsVoiceService', () => {
  const realS3 = new S3Client({ region: 'ap-south-1', credentials: { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'secret' } });

  it('presigned POST: S3 enforces size range and content type, 2-minute expiry, key under voice/', async () => {
    const svc = new AwsVoiceService(realS3, {} as TranscribeClient, 'lwm-voice');
    const t = await svc.createUpload('audio/webm');
    expect(t.fields.key).toBe(`voice/${t.id}.webm`);
    const policy = JSON.parse(Buffer.from(t.fields.Policy!, 'base64').toString());
    expect(policy.conditions).toEqual(expect.arrayContaining([['content-length-range', 1000, MAX_AUDIO_BYTES], ['eq', '$Content-Type', 'audio/webm']]));
    expect(new Date(policy.expiration).getTime() - Date.now()).toBeLessThanOrEqual(120_000);
  });

  it('start: finds the clip, asks Transcribe to detect hi-IN / en-IN; missing clip → not found', async () => {
    const s3 = fakeClient({ HeadObjectCommand: (i) => { if (String(i.Key).endsWith('.webm')) return { ContentLength: 5000 }; throw Object.assign(new Error('nf'), { name: 'NotFound' }); }, DeleteObjectCommand: () => ({}) });
    const tr = fakeClient({ StartTranscriptionJobCommand: () => ({}) });
    const svc = new AwsVoiceService(s3.client as unknown as S3Client, tr.client as unknown as TranscribeClient, 'lwm-voice');
    await svc.start(ID);
    expect(tr.calls[0]!.input).toMatchObject({ TranscriptionJobName: `lwm-${ID}`, Media: { MediaFileUri: `s3://lwm-voice/voice/${ID}.webm` }, MediaFormat: 'webm', IdentifyLanguage: true, LanguageOptions: ['hi-IN', 'en-IN'] });
    expect(tr.calls[0]!.input.OutputBucketName).toBeUndefined();
    const none = fakeClient({ HeadObjectCommand: () => { throw Object.assign(new Error('nf'), { name: 'NotFound' }); } });
    await expect(new AwsVoiceService(none.client as unknown as S3Client, tr.client as unknown as TranscribeClient, 'b').start(ID)).rejects.toThrow('not found');
  });

  it('start failure deletes the audio right away', async () => {
    const s3 = fakeClient({ HeadObjectCommand: () => ({ ContentLength: 5000 }), DeleteObjectCommand: () => ({}) });
    const tr = fakeClient({ StartTranscriptionJobCommand: () => { throw Object.assign(new Error('boom'), { name: 'LimitExceededException' }); } });
    await expect(new AwsVoiceService(s3.client as unknown as S3Client, tr.client as unknown as TranscribeClient, 'lwm-voice').start(ID)).rejects.toThrow('boom');
    expect(s3.calls.map((c) => c.name)).toContain('DeleteObjectCommand');
  });

  it('poll COMPLETED: returns the text, then deletes the audio AND the Transcribe job', async () => {
    const s3 = fakeClient({ DeleteObjectCommand: () => ({}) });
    const tr = fakeClient({
      GetTranscriptionJobCommand: () => ({ TranscriptionJob: { TranscriptionJobStatus: 'COMPLETED', LanguageCode: 'hi-IN', Media: { MediaFileUri: `s3://lwm-voice/voice/${ID}.webm` }, Transcript: { TranscriptFileUri: 'https://transcribe/x.json' } } }),
      DeleteTranscriptionJobCommand: () => ({}),
    });
    const svc = new AwsVoiceService(s3.client as unknown as S3Client, tr.client as unknown as TranscribeClient, 'lwm-voice', async () => ({ results: { transcripts: [{ transcript: 'दो लोग घाट के पास' }] } }));
    expect(await svc.poll(ID)).toEqual({ status: 'COMPLETED', text: 'दो लोग घाट के पास', language: 'hi-IN' });
    expect(s3.calls).toEqual([{ name: 'DeleteObjectCommand', input: { Bucket: 'lwm-voice', Key: `voice/${ID}.webm` } }]);
    expect(tr.calls.map((c) => c.name)).toContain('DeleteTranscriptionJobCommand');
  });

  it('poll FAILED cleans up too; IN_PROGRESS touches nothing; never deletes outside voice/', async () => {
    const s3 = fakeClient({ DeleteObjectCommand: () => ({}) });
    let status = 'IN_PROGRESS';
    let uri = `s3://lwm-voice/voice/${ID}.webm`;
    const tr = fakeClient({ GetTranscriptionJobCommand: () => ({ TranscriptionJob: { TranscriptionJobStatus: status, FailureReason: 'bad audio', Media: { MediaFileUri: uri } } }), DeleteTranscriptionJobCommand: () => ({}) });
    const svc = new AwsVoiceService(s3.client as unknown as S3Client, tr.client as unknown as TranscribeClient, 'lwm-voice');
    expect(await svc.poll(ID)).toEqual({ status: 'IN_PROGRESS' });
    expect(s3.calls).toHaveLength(0);
    status = 'FAILED';
    expect(await svc.poll(ID)).toEqual({ status: 'FAILED', reason: 'bad audio' });
    expect(s3.calls).toHaveLength(1);
    uri = 's3://other-bucket/secret.webm';
    await svc.poll(ID);
    expect(s3.calls).toHaveLength(1);
  });
});
