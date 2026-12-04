// SPEC N-19, ARCHITECTURE AD-29: estimating the server's clock.
import { describe, expect, it, vi } from 'vitest';
import { offsetFrom } from './clock';

vi.mock('./socket', () => ({ socket: {} }));

describe('offsetFrom (N-19)', () => {
  it('is zero before any answer', () => {
    expect(offsetFrom([])).toBe(0);
  });

  it('takes the server time as stamped halfway through the round trip', () => {
    // Sent at 1000, back at 1100: the server said 31050, so it runs 30 s ahead.
    expect(offsetFrom([{ sentAt: 1000, receivedAt: 1100, serverAt: 31_050 }])).toBe(30_000);
  });

  it('trusts the sample with the shortest round trip', () => {
    const samples = [
      { sentAt: 0, receivedAt: 900, serverAt: 5_100 }, // slow and lopsided: says 4650
      { sentAt: 1000, receivedAt: 1020, serverAt: 6_010 }, // quick: says 5000
      { sentAt: 2000, receivedAt: 2400, serverAt: 7_350 }, // says 5150
    ];
    expect(offsetFrom(samples)).toBe(5_000);
  });

  it('handles a server behind this screen', () => {
    expect(offsetFrom([{ sentAt: 10_000, receivedAt: 10_010, serverAt: 4_005 }])).toBe(-6_000);
  });
});
