import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it, vi } from 'vitest';
import { createBedrockExtractor, normaliseLlmExtraction, SYSTEM_PROMPT, type BedrockExtractorOptions } from '../src/services/bedrockExtractor.js';

type ParseFn = (params: Record<string, unknown>) => Promise<unknown>;

function fakeClient(parse: ParseFn) {
  return { messages: { parse: vi.fn(parse) } } as unknown as BedrockExtractorOptions['client'] & { messages: { parse: ReturnType<typeof vi.fn> } };
}

const okResponse = (parsed_output: unknown, stop_reason = 'end_turn') => async () => ({ stop_reason, parsed_output, content: [] });
const TEXT = '2 log station gate ke paas, kambal nahi hai';

describe('createBedrockExtractor', () => {
  it('returns validated, normalised model output with method=bedrock', async () => {
    const client = fakeClient(okResponse({ place_text: '  Station Gate ', people: 2, need: 'blanket', urgency_words: ['Shivering', 'shivering', ''] }));
    const log = vi.fn();
    const out = await createBedrockExtractor({ client, modelId: 'anthropic.claude-opus-5-5', log })(TEXT);
    expect(out).toEqual({ place_text: 'station gate', people: 2, need: 'blanket', urgency_words: ['shivering'], method: 'bedrock' });
    expect(log).not.toHaveBeenCalled();
  });

  it('sends the report as delimited data with the system prompt, model, low effort and a JSON format', async () => {
    const client = fakeClient(okResponse({ place_text: null, people: 1, need: 'food', urgency_words: [] }));
    await createBedrockExtractor({ client, modelId: 'anthropic.claude-opus-5-5' })(TEXT);
    const params = client.messages.parse.mock.calls[0]![0] as Record<string, any>;
    expect(params.model).toBe('anthropic.claude-opus-5-5');
    expect(params.system).toBe(SYSTEM_PROMPT);
    expect(params.messages).toEqual([{ role: 'user', content: `<report>${TEXT}</report>` }]);
    expect(params.output_config.effort).toBe('low');
    expect(params.output_config.format.type).toBe('json_schema');
    expect(params).not.toHaveProperty('thinking');
  });

  it('clamps people into 1..50', () => {
    expect(normaliseLlmExtraction({ place_text: null, people: 0, need: 'other', urgency_words: [] }).people).toBe(1);
    expect(normaliseLlmExtraction({ place_text: null, people: 400, need: 'other', urgency_words: [] }).people).toBe(50);
  });

  it.each([
    ['invalid need', okResponse({ place_text: null, people: 2, need: 'pizza', urgency_words: [] }), 'invalid_output'],
    ['missing fields', okResponse({ people: 2 }), 'invalid_output'],
    ['null parsed output', okResponse(null), 'invalid_output'],
    ['refusal', okResponse(null, 'refusal'), 'refusal'],
    ['max_tokens', okResponse(null, 'max_tokens'), 'max_tokens'],
    ['network error', async () => { throw new Error('getaddrinfo ENOTFOUND'); }, 'unexpected'],
    ['timeout', async () => { throw new Anthropic.APIConnectionTimeoutError(); }, 'timeout'],
  ] as Array<[string, ParseFn, string]>)('falls back to rules on %s', async (_name, parse, kind) => {
    const log = vi.fn();
    const out = await createBedrockExtractor({ client: fakeClient(parse), modelId: 'm', log })(TEXT);
    expect(out).toMatchObject({ method: 'rules', people: 2, need: 'blanket', place_text: 'station gate' });
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ kind }));
  });

  it('classifies HTTP errors (access denied, throttling)', async () => {
    for (const [status, kind] of [[403, 'no_access'], [429, 'rate_limited'], [404, 'model_not_found'], [500, 'api_error']] as const) {
      const log = vi.fn();
      const err = Anthropic.APIError.generate(status, { error: { message: 'x' } }, 'x', new Headers());
      await createBedrockExtractor({ client: fakeClient(async () => { throw err; }), modelId: 'm', log })(TEXT);
      expect(log).toHaveBeenCalledWith(expect.objectContaining({ kind, status }));
    }
  });
});
