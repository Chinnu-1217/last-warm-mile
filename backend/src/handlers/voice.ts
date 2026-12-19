import { S3Client } from '@aws-sdk/client-s3';
import { TranscribeClient } from '@aws-sdk/client-transcribe';
import { formatZodError, voiceTranscribeSchema, voiceUploadSchema } from '../domain/validation.js';
import { HttpError, json, parseJsonBody, withErrors, type HttpEvent } from '../lib/http.js';
import { createDocumentClient } from '../repositories/dynamoRequestRepository.js';
import { DynamoDailyBudget, MemoryDailyBudget, type DailyBudget } from '../services/bedrockBudget.js';
import { AwsVoiceService, isVoiceId, VoiceInputError, VoiceNotFoundError, type VoiceService } from '../services/voice.js';

export interface VoiceDeps {
  /** null = voice not configured here (e.g. local dev without AWS): endpoints answer 503. */
  voice: VoiceService | null;
  budget: DailyBudget;
}

/**
 * Public (reporters don't log in), throttled in API Gateway (D-043):
 *   POST /voice/upload           {type}  → presigned S3 POST for one clip (≤ 1 MB, 2 min)
 *   POST /voice/transcribe       {id}    → starts Amazon Transcribe (counts against TRANSCRIBE_DAILY_LIMIT)
 *   GET  /voice/transcribe/{id}          → IN_PROGRESS | COMPLETED {text} | FAILED; audio + job deleted when done
 * The transcript is returned to the reporter to correct; nothing is stored as a report until they submit it.
 */
export function makeVoiceHandler(getDeps: () => VoiceDeps) {
  return withErrors(async (event: HttpEvent) => {
    const { voice, budget } = getDeps();
    if (!voice) throw new HttpError(503, 'Voice reports are not available here. Please type your report.');
    const method = event.requestContext.http.method;
    const path = event.rawPath ?? '';
    try {
      if (method === 'POST' && path.endsWith('/voice/upload')) {
        const parsed = voiceUploadSchema.safeParse(parseJsonBody(event));
        if (!parsed.success) throw new HttpError(400, 'Unsupported recording format', formatZodError(parsed.error));
        return json(200, await voice.createUpload(parsed.data.type));
      }
      if (method === 'POST' && path.endsWith('/voice/transcribe')) {
        const parsed = voiceTranscribeSchema.safeParse(parseJsonBody(event));
        if (!parsed.success) throw new HttpError(400, 'Invalid recording id', formatZodError(parsed.error));
        if (!(await budget.tryConsume())) {
          throw new HttpError(429, "Today's voice limit has been reached. Please type your report instead.");
        }
        await voice.start(parsed.data.id);
        return json(202, { id: parsed.data.id, status: 'IN_PROGRESS' });
      }
      if (method === 'GET' && path.includes('/voice/transcribe/')) {
        const id = event.pathParameters?.id ?? '';
        if (!isVoiceId(id)) throw new HttpError(400, 'Invalid recording id');
        return json(200, { id, ...(await voice.poll(id)) });
      }
    } catch (err) {
      if (err instanceof VoiceNotFoundError) throw new HttpError(404, err.message);
      if (err instanceof VoiceInputError) throw new HttpError(400, err.message);
      throw err;
    }
    throw new HttpError(404, 'Not found');
  });
}

function build(): VoiceDeps {
  const bucket = process.env.VOICE_BUCKET;
  const limit = Number(process.env.TRANSCRIBE_DAILY_LIMIT ?? 50);
  const table = process.env.USAGE_TABLE;
  const budget: DailyBudget = table
    ? new DynamoDailyBudget(createDocumentClient(process.env.DYNAMODB_ENDPOINT), table, limit, () => new Date(), 'transcribe')
    : process.env.AWS_LAMBDA_FUNCTION_NAME
      ? { tryConsume: async () => false } // misconfigured in AWS: never transcribe unmetered
      : new MemoryDailyBudget(limit, () => new Date(), 'transcribe');
  return { voice: bucket ? new AwsVoiceService(new S3Client({}), new TranscribeClient({}), bucket) : null, budget };
}

let deps: VoiceDeps | undefined;
export const handler = makeVoiceHandler(() => (deps ??= build()));
