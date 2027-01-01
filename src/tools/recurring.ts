import { z } from 'zod';
import { defineTool } from './define.js';
import {
  amountCents,
  currency,
  description,
  expenseCategory,
  intervalMonths,
  isoDateTime,
  shareList,
  splitList,
  uuid,
} from './fields.js';
import { splitByShares } from './split-shares.js';

const templateId = uuid.describe('Fixed-cost template id, from recurring_list.');
const templateSplits =
  'Amount owed per member for each charge, adding up to amountCents; send this or splitShares.';
const templateShares =
  'Split by weights instead of splits: the server computes the amounts and the app keeps the weights for later amount changes.';
const expectedDueAt = 'nextDueAt of the template exactly as last read from recurring_list.';
// The fields the app counts as an edit; the expectedNextDueAt guard alone changes nothing.
const editFields = [
  'description',
  'category',
  'amountCents',
  'paidByMemberId',
  'intervalMonths',
  'nextDueAt',
  'splits',
  'splitShares',
  'paused',
] as const;

export const recurringTools = [
  defineTool({
    name: 'recurring_list',
    title: 'List fixed costs',
    description:
      "List the flat's fixed-cost templates (recurring expenses such as rent), paused ones included, ordered by nextDueAt. Use it to find a template id or see what is due next; use recurring_get for one known template and expense_list for charges already booked.",
    route: 'GET /recurring-expenses',
    input: z.strictObject({}),
  }),
  defineTool({
    name: 'recurring_get',
    title: 'Get a fixed cost',
    description:
      'Read one fixed-cost template with its splits. Use it for the current nextDueAt before recurring_update or recurring_advance; use recurring_list when you do not know the id.',
    route: 'GET /recurring-expenses/{id}',
    input: z.strictObject({ id: templateId }),
  }),
  defineTool({
    name: 'recurring_create',
    title: 'Create a fixed cost',
    description:
      'Create a fixed-cost template, such as monthly rent, that the app books as an expense whenever it is due. Use expense_create for a one-off payment. This call books nothing itself; flatmates are notified at later bookings. Send exactly one of splits and splitShares. If someone else pays, you need a share above zero.',
    route: 'POST /recurring-expenses',
    input: z
      .strictObject({
        description: description.describe(
          'Label shown on the template and every booked expense, for example "Rent".',
        ),
        category: expenseCategory
          .default('other')
          .describe('Category of each booked expense; omitted means other.'),
        amountCents: amountCents.describe(
          'Amount of each charge: 1250 is 12.50 EUR, 1.250 KWD, and 1250 in currencies ManaWG keeps without decimals, such as JPY, HUF, IDR, COP, PKR and IQD.',
        ),
        paidByMemberId: uuid.describe(
          'Member who pays the charge and is owed the money back, from flat_get.',
        ),
        nextDueAt: isoDateTime.describe(
          'First due date, at most 366 days back (missed charges get booked) and 10 years ahead.',
        ),
        splits: splitList.optional().describe(templateSplits),
        splitShares: shareList.optional().describe(templateShares),
        currency: currency.describe(
          "ISO 4217 code of every charge, fixed once created; omit for the flat's currency.",
        ),
        intervalMonths: intervalMonths
          .default(1)
          .describe('Months between charges; omitted means 1.'),
      })
      .refine((input) => (input.splits === undefined) !== (input.splitShares === undefined), {
        message: 'Send exactly one of splits and splitShares',
        path: ['splits'],
      }),
    // The app checks the amounts against the weights, so a split by shares is turned into both here.
    body: ({ splitShares, ...rest }) =>
      splitShares ? { ...rest, splits: splitByShares(rest.amountCents, splitShares, true) } : rest,
  }),
  defineTool({
    name: 'recurring_update',
    title: 'Edit or pause a fixed cost',
    description:
      'Edit, pause or resume a fixed-cost template; send only what changes. Use recurring_delete to remove it for good. Creator or admin only; the currency cannot change. Resuming skips charges missed during a manual pause. A new amountCents needs new splits unless split by shares. If someone else pays, changing amount or shares needs your own share.',
    route: 'PATCH /recurring-expenses/{id}',
    input: z
      .strictObject({
        id: templateId,
        description: description.optional().describe('New label; omit to keep it.'),
        category: expenseCategory
          .optional()
          .describe('New category for booked expenses; omit to keep it.'),
        amountCents: amountCents
          .optional()
          .describe(
            "New amount per charge, smallest unit of the template's own currency; omit to keep it.",
          ),
        paidByMemberId: uuid
          .optional()
          .describe('New paying member, from flat_get; omit to keep the current one.'),
        intervalMonths: intervalMonths
          .optional()
          .describe('New number of months between charges; omit to keep it.'),
        nextDueAt: isoDateTime
          .optional()
          .describe(
            'New next due date, at most 366 days back and 10 years ahead; omit to keep it.',
          ),
        splits: splitList.optional().describe(`${templateSplits} Replaces all shares.`),
        splitShares: shareList
          .optional()
          .describe(`${templateShares} Needs amountCents, even if unchanged.`),
        paused: z
          .boolean()
          .optional()
          .describe('true stops automatic booking, false resumes it, omitted leaves it as is.'),
        expectedNextDueAt: isoDateTime.optional().describe(expectedDueAt),
        expectedUpdatedAt: isoDateTime
          .optional()
          .describe(
            'updatedAt from recurring_get; the edit is refused if anyone saved the template since.',
          ),
      })
      .refine((input) => editFields.some((field) => input[field] !== undefined), {
        message: 'Send at least one field to change',
        path: ['description'],
      })
      .refine((input) => input.splits === undefined || input.splitShares === undefined, {
        message: 'Send only one of splits and splitShares',
        path: ['splits'],
      })
      .refine((input) => input.splitShares === undefined || input.amountCents !== undefined, {
        message: 'splitShares needs amountCents, the amount the weights are applied to',
        path: ['amountCents'],
      }),
    body: ({ id: _id, splitShares, ...rest }) =>
      splitShares && rest.amountCents !== undefined
        ? { ...rest, splits: splitByShares(rest.amountCents, splitShares, true) }
        : rest,
  }),
  defineTool({
    name: 'recurring_advance',
    title: 'Advance a fixed cost',
    description:
      "Move a template's nextDueAt on by one interval when the current charge is already booked but the date has not moved; it creates no expense. To book a due charge use expense_create with recurringExpenseId, which also advances the date. To change the date or schedule use recurring_update. Fails on a paused template.",
    route: 'PATCH /recurring-expenses',
    input: z.strictObject({
      id: templateId,
      expectedNextDueAt: isoDateTime.describe(expectedDueAt),
    }),
  }),
  defineTool({
    name: 'recurring_delete',
    title: 'Delete a fixed cost',
    description:
      'Permanently delete a fixed-cost template so it is no longer booked; expenses already booked from it stay. There is no undo: to stop bookings for a while use recurring_update with paused true. Creator or admin only.',
    route: 'DELETE /recurring-expenses',
    confirm: () => 'Delete this fixed cost? Expenses already booked from it stay.',
    input: z.strictObject({ id: templateId }),
    body: (input) => ({ id: input.id }),
  }),
];
