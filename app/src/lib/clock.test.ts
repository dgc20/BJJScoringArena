import { describe, expect, it } from 'vitest';
import { clockOffset } from './clock';

describe('clockOffset', () => {
  it('measures a phone that is 5 seconds slow', () => {
    // Phone says 1000 -> 1100; the server answered halfway, at 6050.
    expect(clockOffset([{ sentAt: 1000, receivedAt: 1100, serverAt: 6050 }])).toBe(5000);
  });

  it('trusts the quickest round trip', () => {
    const slow = { sentAt: 0, receivedAt: 2000, serverAt: 1900 };
    const quick = { sentAt: 3000, receivedAt: 3040, serverAt: 3020 };
    expect(clockOffset([slow, quick])).toBe(0);
  });
});
