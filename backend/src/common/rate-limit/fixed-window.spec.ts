import { jest } from '@jest/globals';
import { FixedWindow } from './fixed-window';

describe('FixedWindow', () => {
  let now = 1_000_000;

  beforeEach(() => {
    now = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('allows up to the limit per key and window, then refuses', () => {
    const w = new FixedWindow(3);
    expect([w.allow('a'), w.allow('a'), w.allow('a'), w.allow('a')]).toEqual([true, true, true, false]);
    // Other keys are counted separately
    expect(w.allow('b')).toBe(true);
  });

  it('starts a fresh window after 60 seconds', () => {
    const w = new FixedWindow(1);
    expect(w.allow('a')).toBe(true);
    expect(w.allow('a')).toBe(false);
    now += 60_000;
    expect(w.allow('a')).toBe(true);
  });

  it('never holds more than maxKeys windows, even when flooded with unique keys', () => {
    const w = new FixedWindow(5, 100);
    for (let i = 0; i < 10_000; i++) w.allow(`flood-${i}`);
    expect(w.size).toBeLessThanOrEqual(100);
  });

  it('drops expired windows before live ones when full', () => {
    const w = new FixedWindow(1, 3);
    w.allow('old');
    now += 60_000; // 'old' has expired
    w.allow('a');
    w.allow('a'); // 'a' is now at its limit
    w.allow('b');
    w.allow('c'); // full: 'old' goes, 'a' keeps its count
    expect(w.size).toBe(3);
    expect(w.allow('a')).toBe(false);
  });

  it('evicts the oldest live window when every window is live', () => {
    const w = new FixedWindow(1, 2);
    w.allow('first');
    w.allow('second');
    w.allow('third'); // evicts 'first'
    expect(w.size).toBe(2);
    expect(w.allow('second')).toBe(false);
    expect(w.allow('first')).toBe(true); // forgotten, so counted afresh
  });
});
