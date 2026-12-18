import { extractWithRules } from '../domain/ruleExtractor.js';
import { createReportSchema, formatZodError } from '../domain/validation.js';
import { getRequestRepository } from '../lib/config.js';
import { HttpError, json, parseJsonBody, withErrors, type HttpEvent } from '../lib/http.js';
import { ingestReport, type ServiceDeps } from '../services/requestService.js';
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

const temperature = createOpenMeteoLookup();

export const handler = makeCreateReportHandler(() => ({
  repo: getRequestRepository(),
  extract: async (text) => extractWithRules(text),
  temperature,
}));
