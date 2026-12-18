import { describe, expect, it, vi } from 'vitest';
import { MemoryDailyBudget, withDailyBudget } from '../src/services/bedrockBudget.js';
import type { ExtractedReport } from '../src/domain/types.js';

const modelResult = { people: 9, need: 'blanket', place_text: 'x', urgency_words: [], method: 'bedrock' } as unknown as ExtractedReport;

describe('daily Bedrock budget', () => {
  it('uses the model until the daily limit, then rules, and resets the next UTC day', async () => {
    let now = new Date('2026-12-18T10:00:00Z');
    const model = vi.fn(async () => modelResult);
    const log = vi.fn();
    const extract = withDailyBudget(model, new MemoryDailyBudget(2, () => now), log);
    expect((await extract('2 log gate')).method).toBe('bedrock');
    expect((await extract('2 log gate')).method).toBe('bedrock');
    const third = await extract('2 log station gate ke paas');
    expect(third.method).toBe('rules');
    expect(third.people).toBe(2);
    expect(model).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ kind: 'daily_budget' }));
    now = new Date('2026-12-19T00:00:01Z');
    expect((await extract('2 log gate')).method).toBe('bedrock');
  });

  it('a limit of 0 never calls the model', async () => {
    const model = vi.fn(async () => modelResult);
    const extract = withDailyBudget(model, new MemoryDailyBudget(0), () => {});
    expect((await extract('3 log ghat')).method).toBe('rules');
    expect(model).not.toHaveBeenCalled();
  });
});
