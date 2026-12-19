import { describe, expect, it } from 'vitest';
import { buildReason, computeScore, hoursBetween } from '../src/domain/scoring.js';

describe('computeScore', () => {
    it('checks temperature scoring at and just below the 10°C threshold', () => {
    const input = {
      people: 1,
      hoursWaiting: 0,
      independentReports: 0,
    };

    const atThreshold = computeScore({
      ...input,
      tempC: 10,
    });

    const belowThreshold = computeScore({
      ...input,
      tempC: 9.5,
    });

    expect(atThreshold.breakdown.temp_weight).toBe(0);
    expect(belowThreshold.breakdown.temp_weight).toBe(2);
  });

  it('matches the documented formula (4°C, 2 people, 3 h, 0 duplicates)', () => {
    const r = computeScore({ tempC: 4, people: 2, hoursWaiting: 3, independentReports: 0 });
    expect(r.breakdown).toEqual({ temp_weight: 24, people_weight: 6, wait_weight: 15, confidence_bonus: 0 });
    expect(r.score).toBe(45);
    expect(r.reason).toBe('4°C now, 2 people, waiting 3 h');
  });

  it('caps people at 6 and adds +5 per independent report', () => {
    const r = computeScore({ tempC: 2, people: 10, hoursWaiting: 0, independentReports: 2 });
    expect(r.breakdown.people_weight).toBe(18);
    expect(r.breakdown.confidence_bonus).toBe(10);
    expect(r.score).toBe(32 + 18 + 0 + 10);
    expect(r.reason).toContain('2 more independent reports');
  });

  it('gives no temperature weight at or above 10°C, or when unknown', () => {
    expect(computeScore({ tempC: 15, people: 1, hoursWaiting: 0, independentReports: 0 }).breakdown.temp_weight).toBe(0);
    const unknown = computeScore({ tempC: null, people: 1, hoursWaiting: 0, independentReports: 0 });
    expect(unknown.breakdown.temp_weight).toBe(0);
    expect(unknown.reason).toMatch(/^temperature unknown/);
  });

  it('handles sub-zero temperatures and negative inputs safely', () => {
    expect(computeScore({ tempC: -2, people: 1, hoursWaiting: 0, independentReports: 0 }).breakdown.temp_weight).toBe(48);
    const r = computeScore({ tempC: 5, people: -3, hoursWaiting: -1, independentReports: -1 });
    expect(r.breakdown.people_weight).toBe(0);
    expect(r.breakdown.wait_weight).toBe(0);
    expect(r.breakdown.confidence_bonus).toBe(0);
  });

  it('ranks colder, longer-waiting, larger groups higher', () => {
    const a = computeScore({ tempC: 3, people: 4, hoursWaiting: 2, independentReports: 1 }).score;
    const b = computeScore({ tempC: 8, people: 1, hoursWaiting: 0.5, independentReports: 0 }).score;
    expect(a).toBeGreaterThan(b);
  });
});

describe('helpers', () => {
  it('formats short waits in minutes and singular forms', () => {
    expect(buildReason(4.4, 1, 0.25, 1)).toBe('4°C now, 1 person, waiting 15 min, 1 more independent report');
  });
  it('computes hours between ISO time and now, never negative', () => {
    expect(hoursBetween('2026-01-01T00:00:00Z', new Date('2026-01-01T03:30:00Z'))).toBe(3.5);
    expect(hoursBetween('2026-01-01T05:00:00Z', new Date('2026-01-01T03:00:00Z'))).toBe(0);
  });
});
