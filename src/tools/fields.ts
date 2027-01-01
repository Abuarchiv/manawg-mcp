import { z } from 'zod';
import { SUPPORTED_CURRENCIES } from './currencies.js';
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
/** The app's largest amount, in the smallest unit of whatever the currency is. */
export const AMOUNT_MAX = 1_000_000_000;
export const splitSchema = z.strictObject({
  debtorMemberId: uuid.describe(
    'Member who owes this share, from flat_get. The payer may appear here to cover their own share.',
  ),
  amountCents: z
    .number()
    .int()
    .min(0)
    .max(AMOUNT_MAX)
    .describe('Share of this member, same unit as the total. All shares must add up to it.'),
});
/** The bound is the app's maximum number of splits per expense. */
export const splitList = z.array(splitSchema).min(1).max(50);
/** One debtor and their weight in a split by shares; the cents are computed from the weights. */
export const shareSchema = z.strictObject({
  debtorMemberId: uuid.describe(
    'Member who takes part in the split, from flat_get. The payer may appear here to cover their own share.',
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
export const amountCents = z.number().int().min(1).max(AMOUNT_MAX);
const KNOWN_CURRENCIES: ReadonlySet<string> = new Set(SUPPORTED_CURRENCIES);
// Checked here rather than advertised as an enum, which would cost every client tokens per field.
// No default: the app applies the flat's currency to a request that names none.
export const currency = z
  .string()
  .length(3)
  .refine((code) => KNOWN_CURRENCIES.has(code), 'Unsupported ISO 4217 currency code')
  .optional();
// The app knows the valid names; no default, so an older server is not sent a field it lacks.
export const timeZone = z.string().min(2).max(64).optional();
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
