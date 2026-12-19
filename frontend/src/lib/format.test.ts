import { describe, expect, it } from 'vitest';
import { directionsLink, formatDistance, needsAttention, priorityBand, timeAgo } from './format';

describe('format helpers', () => {
  it('maps scores to colour bands', () => {
    expect(priorityBand(60)).toBe('critical');
    expect(priorityBand(40)).toBe('high');
    expect(priorityBand(25)).toBe('medium');
    expect(priorityBand(5)).toBe('low');
  });
  it('formats distances', () => {
    expect(formatDistance(null)).toBeNull();
    expect(formatDistance(0.42)).toBe('420 m away');
    expect(formatDistance(3.26)).toBe('3.3 km away');
  });
  it('formats relative times', () => {
    const now = new Date('2026-12-18T20:00:00Z');
    expect(timeAgo('2026-12-18T20:00:00Z', now)).toBe('just now');
    expect(timeAgo('2026-12-18T19:15:00Z', now)).toBe('45 min ago');
    expect(timeAgo('2026-12-18T17:30:00Z', now)).toBe('2 h 30 min ago');
  });
});

describe('needsAttention (mirrors backend alert thresholds)', () => {
  const now = new Date('2026-12-19T22:00:00Z');
  it('flags critical unclaimed after 30 min and claims after 2 h', () => {
    expect(needsAttention({ status: 'OPEN', score: 55, created_at: '2026-12-19T21:29:00Z' }, now)).toBe('critical-unclaimed');
    expect(needsAttention({ status: 'OPEN', score: 55, created_at: '2026-12-19T21:45:00Z' }, now)).toBeNull();
    expect(needsAttention({ status: 'OPEN', score: 49, created_at: '2026-12-19T18:00:00Z' }, now)).toBeNull();
    expect(needsAttention({ status: 'CLAIMED', score: 10, created_at: 'x', claimed_at: '2026-12-19T19:59:00Z' }, now)).toBe('stuck-claim');
    expect(needsAttention({ status: 'CLAIMED', score: 10, created_at: 'x', claimed_at: '2026-12-19T21:00:00Z' }, now)).toBeNull();
  });
  it('builds a directions link in lat,lon order', () => {
    expect(directionsLink(25.3065, 83.0104)).toBe('https://www.google.com/maps/dir/?api=1&destination=25.3065,83.0104');
  });
});
