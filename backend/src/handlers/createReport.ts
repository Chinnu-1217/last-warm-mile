import { AnthropicBedrockMantle } from '@anthropic-ai/bedrock-sdk';
import { extractWithRules } from '../domain/ruleExtractor.js';
import { createReportSchema, formatZodError } from '../domain/validation.js';
import { getRequestRepository } from '../lib/config.js';
import { HttpError, json, parseJsonBody, withErrors, type HttpEvent } from '../lib/http.js';
import { createBedrockExtractor } from '../services/bedrockExtractor.js';
import { ingestReport, type Extractor, type ServiceDeps } from '../services/requestService.js';
import { createOpenMeteoLookup } from '../services/weather.js';

/** POST /reports: public (no login). Typed report → extracted, scored, stored request. */
export function makeCreateReportHandler(getDeps: () => ServiceDeps) {
  return withErrors(async (event: HttpEvent) => {
    const parsed = createReportSchema.safeParse(parseJsonBody(event));
    if (!parsed.success) throw new HttpError(400, 'Invalid report', formatZodError(parsed.error));
    const request = await ingestReport(parsed.data, getDeps());
    // Reporter gets the extraction back so they can see what was understood. No other requests are exposed.
    return json(201, {
      request: {
        id: request.id,
        people: request.people,
        need: request.need,
        place_text: request.place_text,
        urgency_words: request.urgency_words,
        score: request.score,
        reason: request.reason,
        score_breakdown: request.score_breakdown,
        temp_c: request.temp_c,
        extraction_method: request.extraction_method,
        status: request.status,
        created_at: request.created_at,
      },
    });
  });
}

/**
 * Extractor selection (PROJECT_CONTEXT.md §8):
 *   BEDROCK_MODEL_ID set   → Claude on Amazon Bedrock (bedrock-mantle), falling back to rules on any failure
 *   BEDROCK_MODEL_ID unset → rule-based extractor only
 */
function buildExtractor(): Extractor {
  const modelId = process.env.BEDROCK_MODEL_ID?.trim();
  if (!modelId) return async (text) => extractWithRules(text);
  const client = new AnthropicBedrockMantle({
    awsRegion: process.env.BEDROCK_REGION || process.env.AWS_REGION,
    timeout: Number(process.env.BEDROCK_TIMEOUT_MS ?? 8000), // keep well inside the Lambda timeout
    maxRetries: 1,
  });
  return createBedrockExtractor({ client, modelId });
}

const temperature = createOpenMeteoLookup();
const extract = buildExtractor();

export const handler = makeCreateReportHandler(() => ({
  repo: getRequestRepository(),
  extract,
  temperature,
}));
