import { describe, expect, it } from 'vitest';
import { formatAlert, selectEscalations, selectStaleClaims } from '../src/domain/alerts.js';
import type { AssistanceRequest } from '../src/domain/types.js';
import { MemoryRequestRepository } from '../src/repositories/memoryRequestRepository.js';
import { runScheduledCheck } from '../src/services/alerts.js';

const NOW = new Date('2026-12-19T22:00:00Z');
function req(id: string, over: Partial<AssistanceRequest> = {}): AssistanceRequest {
  return {
    id, lat: 25.3065, lon: 83.0104, location_source: 'device', people: 4, need: 'blanket', place_text: 'ghat', status: 'OPEN', reports_count: 1,
    score: 0, reason: '', score_breakdown: { temp_weight: 0, people_weight: 0, wait_weight: 0, confidence_bonus: 0 }, temp_c: 3, urgency_words: [],
    source_texts: ['secret report text'], extraction_method: 'rules', is_simulated: false, created_at: '2026-12-19T21:00:00Z', updated_at: '2026-12-19T21:00:00Z', ...over,
  };
}
// temp 3°C → 28, 4 people → 12, 1 h → 5: score 45 (high). 2 h → 50 (critical).

describe('alert selection', () => {
  it('escalates only critical OPEN requests waiting ≥ 30 min that were not alerted before', () => {
    const r = [
      req('crit', { score: 55, created_at: '2026-12-19T21:20:00Z' }),
      req('fresh', { score: 60, created_at: '2026-12-19T21:45:00Z' }),
      req('high', { score: 45 }),
      req('done', { score: 60, escalated_at: 'x' }),
    ];
    expect(selectEscalations(r, NOW).map((x) => x.id)).toEqual(['crit']);
  });
  it('flags claims older than 2 h once', () => {
    const r = [
      req('old', { status: 'CLAIMED', claimed_at: '2026-12-19T19:30:00Z' }),
      req('new', { status: 'CLAIMED', claimed_at: '2026-12-19T21:00:00Z' }),
      req('told', { status: 'CLAIMED', claimed_at: '2026-12-19T18:00:00Z', stale_claim_alerted_at: 'x' }),
    ];
    expect(selectStaleClaims(r, NOW).map((x) => x.id)).toEqual(['old']);
  });
  it('alert text has no coordinates, report text or volunteer ids', () => {
    const { subject, message } = formatAlert([req('a', { score: 55 })], [req('b', { status: 'CLAIMED', claimed_at: '2026-12-19T19:00:00Z', claimed_by: 'vol-secret' })], NOW, 'https://app.example/');
    expect(subject).toBe('Last Warm Mile: 1 critical unclaimed, 1 stuck claim(s)');
    expect(message).toContain('https://app.example/coordinator');
    expect(message).toContain('blanket for 4 near ghat');
    for (const leak of ['25.30', '83.01', 'secret report text', 'vol-secret']) expect(message).not.toContain(leak);
  });
});

describe('runScheduledCheck', () => {
  async function setup() {
    const repo = new MemoryRequestRepository();
    await repo.create(req('crit', { created_at: '2026-12-19T20:00:00Z' })); // rescored at NOW: 28 + 12 + 10 = 50
    await repo.create(req('calm', { temp_c: 15, created_at: '2026-12-19T20:00:00Z' }));
    await repo.create(req('stuck'));
    await repo.claim('stuck', 'vol-1', '2026-12-19T19:00:00Z');
    const sent: Array<{ subject: string; message: string }> = [];
    return { repo, sent, publish: async (subject: string, message: string) => void sent.push({ subject, message }) };
  }

  it('rescores, alerts once per request in a single message, and stays quiet on the next run', async () => {
    const { repo, sent, publish } = await setup();
    const first = await runScheduledCheck({ repo, publish, now: () => NOW });
    expect(first).toMatchObject({ escalated: ['crit'], staleClaims: ['stuck'], published: true });
    expect(sent).toHaveLength(1);
    expect((await repo.get('crit'))!.escalated_at).toBe(NOW.toISOString());
    const second = await runScheduledCheck({ repo, publish, now: () => new Date(NOW.getTime() + 600_000) });
    expect(second).toMatchObject({ escalated: [], staleClaims: [], published: false });
    expect(sent).toHaveLength(1);
  });

  it('two overlapping runs send the alert only once', async () => {
    const { repo, sent, publish } = await setup();
    await Promise.all([runScheduledCheck({ repo, publish, now: () => NOW }), runScheduledCheck({ repo, publish, now: () => NOW })]);
    const ids = sent.flatMap((s) => s.message.match(/near ghat/g) ?? []);
    expect(ids).toHaveLength(2); // crit + stuck, each once in total
  });

  it('a failed send undoes the marks so the next run retries', async () => {
    const { repo, sent, publish } = await setup();
    await expect(runScheduledCheck({ repo, publish: async () => { throw new Error('SNS down'); }, now: () => NOW })).rejects.toThrow('SNS down');
    expect((await repo.get('crit'))!.escalated_at).toBeUndefined();
    expect((await runScheduledCheck({ repo, publish, now: () => NOW })).published).toBe(true);
    expect(sent).toHaveLength(1);
  });

  it('nothing to report → nothing sent', async () => {
    const repo = new MemoryRequestRepository();
    const sent: string[] = [];
    expect((await runScheduledCheck({ repo, publish: async (s) => void sent.push(s), now: () => NOW })).published).toBe(false);
    expect(sent).toEqual([]);
  });
});
