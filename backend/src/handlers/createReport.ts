import { AnthropicBedrockMantle } from '@anthropic-ai/bedrock-sdk';
import { extractWithRules } from '../domain/ruleExtractor.js';
import { createReportSchema, formatZodError } from '../domain/validation.js';
import { getRequestRepository } from '../lib/config.js';
import { HttpError, json, parseJsonBody, withErrors, type HttpEvent } from '../lib/http.js';
import { createDocumentClient } from '../repositories/dynamoRequestRepository.js';
import { DynamoDailyBudget, MemoryDailyBudget, withDailyBudget } from '../services/bedrockBudget.js';
import { createBedrockExtractor } from '../services/bedrockExtractor.js';
import { createNominatimGeocoder, parseViewbox, type Geocoder } from '../services/geocoder.js';
import { ingestReport, UnresolvableLocationError, type Extractor, type ServiceDeps } from '../services/requestService.js';
import { createOpenMeteoLookup } from '../services/weather.js';

/** POST /reports: public (no login). Typed report → extracted, scored, stored request. */
export function makeCreateReportHandler(getDeps: () => ServiceDeps) {
  return withErrors(async (event: HttpEvent) => {
    const parsed = createReportSchema.safeParse(parseJsonBody(event));
    if (!parsed.success) throw new HttpError(400, 'Invalid report', formatZodError(parsed.error));
    let result;
    try {
      result = await ingestReport(parsed.data, getDeps());
    } catch (err) {
      if (err instanceof UnresolvableLocationError) {
        throw new HttpError(422, 'Could not find this place. Please share your location or enter coordinates.', [err.message]);
      }
      throw err;
    }
    const { request, outcome } = result;
    // Reporter gets the extraction back so they can see what was understood. No other requests are exposed.
    return json(outcome === 'new' ? 201 : 200, {
      outcome,
      request: {
        id: request.id,
        people: request.people,
        need: request.need,
        place_text: request.place_text,
        location_source: request.location_source,
        urgency_words: request.urgency_words,
        score: request.score,
        reason: request.reason,
        score_breakdown: request.score_breakdown,
        temp_c: request.temp_c,
        extraction_method: request.extraction_method,
        reports_count: request.reports_count,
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
 * Bedrock calls are capped per UTC day (BEDROCK_DAILY_LIMIT, default 200) via an atomic counter in USAGE_TABLE;
 * past the cap, or without a counter table in AWS, extraction uses rules (cost fails closed).
 */
function buildExtractor(): Extractor {
  const modelId = process.env.BEDROCK_MODEL_ID?.trim();
  if (!modelId) return async (text) => extractWithRules(text);
  const client = new AnthropicBedrockMantle({
    awsRegion: process.env.BEDROCK_REGION || process.env.AWS_REGION,
    timeout: Number(process.env.BEDROCK_TIMEOUT_MS ?? 8000), // keep well inside the Lambda timeout
    maxRetries: 1,
  });
  const limit = Number(process.env.BEDROCK_DAILY_LIMIT ?? 200);
  const table = process.env.USAGE_TABLE;
  const budget = table
    ? new DynamoDailyBudget(createDocumentClient(process.env.DYNAMODB_ENDPOINT), table, limit)
    : process.env.AWS_LAMBDA_FUNCTION_NAME
      ? { tryConsume: async () => false } // misconfigured in AWS: never call Bedrock unmetered
      : new MemoryDailyBudget(limit); // local dev only
  return withDailyBudget(createBedrockExtractor({ client, modelId }), budget);
}

/**
 * Geocoding is enabled only when CITY_VIEWBOX ("minLon,minLat,maxLon,maxLat") is set: search is always
 * bounded to the service city (DECISIONS D-023). CITY_NAME and GEOCODER_USER_AGENT are optional.
 */
function buildGeocoder(): Geocoder | undefined {
  const viewbox = process.env.CITY_VIEWBOX;
  if (!viewbox) return undefined;
  if (!parseViewbox(viewbox)) {
    console.error(JSON.stringify({ msg: 'CITY_VIEWBOX is invalid; geocoding disabled', viewbox }));
    return undefined;
  }
  return createNominatimGeocoder({
    viewbox,
    cityName: process.env.CITY_NAME || undefined,
    userAgent: process.env.GEOCODER_USER_AGENT || undefined,
  });
}

const temperature = createOpenMeteoLookup();
const extract = buildExtractor();
const geocode = buildGeocoder();

export const handler = makeCreateReportHandler(() => ({
  repo: getRequestRepository(),
  extract,
  temperature,
  geocode,
}));
