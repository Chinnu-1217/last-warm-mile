import { describe, expect, it } from 'vitest';
import { extractWithRules } from '../src/domain/ruleExtractor.js';
import { makeCreateReportHandler } from '../src/handlers/createReport.js';
import type { HttpEvent } from '../src/lib/http.js';
import { MemoryRequestRepository } from '../src/repositories/memoryRequestRepository.js';
import { findDuplicate, normalizeReportText, type ServiceDeps } from '../src/services/requestService.js';

function setup(start = '2026-12-19T20:00:00Z') {
  const repo = new MemoryRequestRepository();
  let now = new Date(start);
  let n = 0;
  const deps: ServiceDeps = { repo, extract: async (t) => extractWithRules(t), temperature: async () => 6, now: () => now, newId: () => `req-${++n}` };
  const h = makeCreateReportHandler(() => deps);
  const post = async (text: string, lat: number, lon: number) => {
    const res = await h({ headers: {}, body: JSON.stringify({ text, lat, lon }), requestContext: {} } as unknown as HttpEvent);
    return { status: res.statusCode, body: JSON.parse(res.body!) };
  };
  return { repo, post, advance: (min: number) => (now = new Date(now.getTime() + min * 60_000)) };
}
const GHAT = { lat: 25.3065, lon: 83.0104 };

describe('duplicate merge (D-039)', () => {
  it('a second report ~50 m away with the same need is merged: +1 report, higher people, +5 confidence', async () => {
    const { repo, post, advance } = setup();
    const first = await post('2 log ghat ke paas, kambal nahi hai', GHAT.lat, GHAT.lon);
    expect(first.status).toBe(201);
    expect(first.body.outcome).toBe('new');
    advance(20);
    const second = await post('teen log ghat ke paas thand mein, kambal chahiye', GHAT.lat + 0.0004, GHAT.lon);
    expect(second.status).toBe(200);
    expect(second.body.outcome).toBe('merged');
    expect(second.body.request).toMatchObject({ id: 'req-1', reports_count: 2, people: 3 });
    expect(second.body.request.score_breakdown.confidence_bonus).toBe(5);
    const open = await repo.listByStatus('OPEN', 10);
    expect(open).toHaveLength(1);
    expect(open[0]!.source_texts).toHaveLength(2);
  });

  it('the same text again (any case/punctuation) is a repeat: not counted twice', async () => {
    const { repo, post } = setup();
    await post('2 log ghat ke paas, kambal nahi hai', GHAT.lat, GHAT.lon);
    const again = await post('2 LOG ghat ke paas kambal nahi hai!!', GHAT.lat, GHAT.lon);
    expect(again.body.outcome).toBe('repeat');
    expect((await repo.get('req-1'))!.reports_count).toBe(1);
  });

  it('different need, > 150 m, older than 2 h, or no longer OPEN → a new request', async () => {
    const { repo, post, advance } = setup();
    await post('2 log ghat ke paas, kambal nahi hai', GHAT.lat, GHAT.lon);
    expect((await post('2 log ghat ke paas, khana nahi hai, bhookhe hain', GHAT.lat, GHAT.lon)).body.outcome).toBe('new');
    expect((await post('ek aadmi ghat ke paas, kambal chahiye', GHAT.lat + 0.002, GHAT.lon)).body.outcome).toBe('new'); // ~220 m
    advance(121);
    expect((await post('4 log ghat ke paas so rahe hain, kambal do', GHAT.lat, GHAT.lon)).body.outcome).toBe('new');
    await repo.claim('req-4', 'vol-1', 'x');
    expect((await post('5 log ghat ke paas, kambal nahi', GHAT.lat, GHAT.lon)).body.outcome).toBe('new');
    expect(await repo.listByStatus('OPEN', 10)).toHaveLength(4);
  });

  it('the window slides with each merged report', async () => {
    const { post, advance } = setup();
    await post('2 log ghat ke paas, kambal nahi hai', GHAT.lat, GHAT.lon);
    advance(100);
    expect((await post('ghat ke paas do log kaanp rahe hain, kambal', GHAT.lat, GHAT.lon)).body.outcome).toBe('merged');
    advance(100); // 200 min after the first report, 100 after the last
    expect((await post('ghat par log hain, kambal chahiye abhi', GHAT.lat, GHAT.lon)).body.outcome).toBe('merged');
  });

  it('a concurrent change makes the merge retry against fresh data', async () => {
    const { repo, post } = setup();
    await post('2 log ghat ke paas, kambal nahi hai', GHAT.lat, GHAT.lon);
    const realMerge = repo.merge.bind(repo);
    let calls = 0;
    repo.merge = async (id, prev, patch) => {
      calls++;
      if (calls === 1) await realMerge(id, prev, { ...patch, source_texts: [...patch.source_texts.slice(0, -1), 'someone else'], at: '2026-12-19T20:00:01Z' });
      return realMerge(id, prev, patch);
    };
    const res = await post('teen log ghat ke paas, kambal chahiye', GHAT.lat, GHAT.lon);
    expect(res.body.outcome).toBe('merged');
    expect(calls).toBe(2);
    expect((await repo.get('req-1'))!.reports_count).toBe(3);
  });

  it('helpers', () => {
    expect(normalizeReportText('  2 Log, GATE ke paas!! ')).toBe('2 log gate ke paas');
    expect(findDuplicate([], { lat: 1, lon: 1, need: 'blanket' }, new Date())).toBeNull();
  });
});

describe('deleteSimulated (demo cleanup guard)', () => {
  it('deletes simulated requests and their claims, never real ones', async () => {
    const repo = new MemoryRequestRepository();
    const base = { lat: 1, lon: 1, location_source: 'device' as const, people: 1, need: 'blanket' as const, place_text: null, status: 'OPEN' as const, reports_count: 1, score: 0, reason: '', score_breakdown: { temp_weight: 0, people_weight: 0, wait_weight: 0, confidence_bonus: 0 }, temp_c: null, urgency_words: [], source_texts: [], extraction_method: 'rules' as const, created_at: 'x', updated_at: 'x' };
    await repo.create({ ...base, id: 'sim', is_simulated: true });
    await repo.create({ ...base, id: 'real', is_simulated: false });
    await repo.claim('sim', 'v', 'x');
    expect(await repo.deleteSimulated('real')).toBe(false);
    expect(await repo.deleteSimulated('sim')).toBe(true);
    expect(await repo.get('real')).not.toBeNull();
    expect(repo.claims.has('sim')).toBe(false);
  });
});
