/** Smallest and largest weight of one person in a split by shares, as the app accepts them. */
export const SHARE_WEIGHT_MIN = 1;
export const SHARE_WEIGHT_MAX = 9;

export type ShareWeight = { debtorMemberId: string; shares: number };
export type DebtorShare = { debtorMemberId: string; amountCents: number; shares?: number };

/**
 * Splits `amountCents` in proportion to integer `weights` by largest remainder (Hamilton): every
 * share starts at floor(amount * weight / total), the leftover cents go one each to the largest
 * fractional remainders, and ties go to the earlier entry. The sum is exact. This mirrors
 * `distributeCentsByWeights` in the app (apps/web/src/features/expenses/split-math.ts), which
 * checks weighted splits against exactly this distribution: its validation only lets a share
 * differ where remainders tie, and the earlier-entry rule used here is always one of the allowed
 * outcomes.
 */
export function distributeCentsByWeights(
  amountCents: number,
  weights: readonly number[],
): number[] {
  if (!Number.isInteger(amountCents) || amountCents < 0) {
    throw new Error('amountCents must be a non-negative integer');
  }
  if (weights.length === 0) throw new Error('weights must not be empty');
  if (weights.some((weight) => !Number.isInteger(weight) || weight < SHARE_WEIGHT_MIN)) {
    throw new Error('weights must be positive integers');
  }
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const quotas = weights.map((weight, index) => ({
    index,
    cents: Math.floor((amountCents * weight) / total),
    remainder: (amountCents * weight) % total,
  }));
  let leftover = amountCents - quotas.reduce((sum, quota) => sum + quota.cents, 0);
  const byRemainder = [...quotas].sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (const quota of byRemainder) {
    if (leftover <= 0) break;
    quota.cents += 1;
    leftover -= 1;
  }
  return quotas.map((quota) => quota.cents);
}

/**
 * The debtor splits of a total divided by weights. `withShares` keeps each weight on its split,
 * which fixed costs need so the app can split a later amount change again; plain expenses store
 * cents only.
 */
export function splitByShares(
  amountCents: number,
  entries: readonly ShareWeight[],
  withShares: boolean,
): DebtorShare[] {
  const cents = distributeCentsByWeights(
    amountCents,
    entries.map((entry) => entry.shares),
  );
  return entries.map((entry, index) => ({
    debtorMemberId: entry.debtorMemberId,
    amountCents: cents[index] ?? 0,
    ...(withShares ? { shares: entry.shares } : {}),
  }));
}
