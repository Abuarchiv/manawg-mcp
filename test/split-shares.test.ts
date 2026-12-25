import { expect, it } from 'vitest';
import { distributeCentsByWeights, splitByShares } from '../src/tools/split-shares.js';

// Same cases as the app's split-math tests: the cents must match its largest-remainder booking.

it('splits by largest remainder with ties going to the earlier entry', () => {
  expect(distributeCentsByWeights(100, [1, 1, 1])).toEqual([34, 33, 33]);
  expect(distributeCentsByWeights(100, [2, 1])).toEqual([67, 33]);
  expect(distributeCentsByWeights(1000, [1, 2, 3])).toEqual([167, 333, 500]);
  expect(distributeCentsByWeights(1, [1, 1])).toEqual([1, 0]);
  expect(distributeCentsByWeights(0, [3, 4])).toEqual([0, 0]);
  expect(distributeCentsByWeights(1000, [3, 2, 1])).toEqual([500, 333, 167]);
  expect(distributeCentsByWeights(5, [3, 1, 1])).toEqual([3, 1, 1]);
  expect(distributeCentsByWeights(1, [1, 2])).toEqual([0, 1]);
  expect(distributeCentsByWeights(10, [1, 1, 1])).toEqual([4, 3, 3]);
});

it('always adds up to the total and stays within one cent of the exact quota', () => {
  for (const total of [1, 7, 99, 1234, 85_000, 100_000_000]) {
    for (const weights of [[1], [1, 2], [3, 3, 3], [9, 1, 1, 5], [2, 7, 4, 4, 9]]) {
      const cents = distributeCentsByWeights(total, weights);
      expect(cents.reduce((a, b) => a + b, 0)).toBe(total);
      const sum = weights.reduce((a, b) => a + b, 0);
      cents.forEach((value, i) => {
        expect(Math.abs(value - (total * (weights[i] ?? 0)) / sum)).toBeLessThan(1);
      });
    }
  }
});

it('rejects totals and weights the app would not accept', () => {
  expect(() => distributeCentsByWeights(-1, [1])).toThrow();
  expect(() => distributeCentsByWeights(1.5, [1])).toThrow();
  expect(() => distributeCentsByWeights(100, [])).toThrow();
  expect(() => distributeCentsByWeights(100, [0, 1])).toThrow();
});

it('builds splits with or without the weights', () => {
  const entries = [
    { debtorMemberId: 'a', shares: 2 },
    { debtorMemberId: 'b', shares: 1 },
  ];
  expect(splitByShares(100, entries, false)).toEqual([
    { debtorMemberId: 'a', amountCents: 67 },
    { debtorMemberId: 'b', amountCents: 33 },
  ]);
  expect(splitByShares(100, entries, true)).toEqual([
    { debtorMemberId: 'a', amountCents: 67, shares: 2 },
    { debtorMemberId: 'b', amountCents: 33, shares: 1 },
  ]);
});
