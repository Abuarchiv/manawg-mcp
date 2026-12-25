import { z } from 'zod';
import { SHARE_WEIGHT_MAX, SHARE_WEIGHT_MIN } from './split-shares.js';

/**
 * A string that `check` validates, advertised in JSON Schema by its `format` alone: zod would emit
 * its full regex as `pattern`, which costs every client tokens on each field.
 */
function formatted(check: z.ZodType, format: string) {
  return z
    .string()
    .refine((value) => check.safeParse(value).success, `Invalid ${format}`)
    .meta({ format });
}

export const isoDateTime = formatted(z.iso.datetime({ offset: true }), 'date-time');
export const isoDate = formatted(z.iso.date(), 'date');
export const uuid = formatted(z.uuid(), 'uuid');
export const splitSchema = z.strictObject({
  debtorMemberId: uuid.describe(
    'Member who owes this share, from member_list. The payer may appear here to cover their own share.',
  ),
  amountCents: z
    .number()
    .int()
    .min(0)
    .max(100_000_000)
    .describe('Share of this member in cents. All shares together must equal the total.'),
});
/** The bound is the app's maximum number of splits per expense. */
export const splitList = z.array(splitSchema).min(1).max(50);
/** One debtor and their weight in a split by shares; the cents are computed from the weights. */
export const shareSchema = z.strictObject({
  debtorMemberId: uuid.describe(
    'Member who takes part in the split, from member_list. The payer may appear here to cover their own share.',
  ),
  shares: z
    .number()
    .int()
    .min(SHARE_WEIGHT_MIN)
    .max(SHARE_WEIGHT_MAX)
    .describe(
      'Weight of this member, 1 to 9, for example by room size: a member with 2 pays twice as much as one with 1. Members who do not take part are left out of the list.',
    ),
});
/** Same bound as `splitList`: the app's maximum number of splits per expense. */
export const shareList = z.array(shareSchema).min(1).max(50);
/** The bound is the app's maximum interval for a fixed cost. */
export const intervalMonths = z.number().int().min(1).max(24);
export const amountCents = z.number().int().min(1).max(100_000_000);
export const currency = z.enum(['EUR', 'CHF', 'USD', 'GBP']).default('EUR');
export const description = z.string().trim().min(1).max(200);
export const expenseCategory = z.enum([
  'groceries',
  'household',
  'housing',
  'leisure',
  'transport',
  'other',
]);
export const imageUrl = z.string().trim().max(2048).optional();
