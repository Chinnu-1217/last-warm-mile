import { describe, expect, it } from 'vitest';
import { formatDistance, priorityBand, timeAgo } from './format';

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
