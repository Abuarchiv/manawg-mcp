import { z } from 'zod';
import { DEFAULT_MAX_BYTES, fitPage, isRecord } from '../server/results.js';
import { defineTool } from './define.js';
import {
  AMOUNT_MAX,
  amountCents,
  currency,
  description,
  expenseCategory,
  imageUrl,
  isoDateTime,
  shareList,
  splitList,
  uuid,
} from './fields.js';
import { splitByShares } from './split-shares.js';

// Loose because the app returns more keys (remainingCents, expenseId, reason) than it checks;
// settlement_commit sends back only the checked ones.
const settlementPreview = z
  .looseObject({
    netCents: z
      .number()
      .int()
      .min(0)
      .max(2_147_483_647)
      .describe('netCents from settlement_preview.'),
    settleableCents: z
      .number()
      .int()
      .min(0)
      .max(2_147_483_647)
      .describe('settleableCents from settlement_preview.'),
    splits: z
      .array(
        z.looseObject({
          id: uuid.describe('Split id from the settlement_preview splits list.'),
          amountCents: z
            .number()
            .int()
            .min(0)
            .max(AMOUNT_MAX)
            .describe('Amount of this split, copied from the preview.'),
          offset: z
            .boolean()
            .optional()
            .describe('Copied from the preview when present; marks a counter-debt split.'),
        }),
      )
      .max(50)
      .describe('The splits list of settlement_preview, copied unchanged.'),
  })
  .describe(
    'The settlement_preview result for the same members and currency, passed back unchanged.',
  );

const importSource = z.enum([
  'splitwise_csv',
  'splid_csv',
  'tricount_csv',
  'settleup_csv',
  'ocr_text',
]);

export const moneyTools = [
  defineTool({
    name: 'expense_list',
    title: 'List expenses and payments',
    description:
      "List the flat's expenses with their splits, newest first and paged, plus all cash payments. Use it to find expense, split or payment ids and updatedAt. For the debt between the caller and one member use settlement_preview.",
    route: 'GET /expenses',
    output: z.looseObject({
      expenses: z.array(z.looseObject({ id: z.string() })),
      total: z.number(),
      hasMore: z.boolean(),
      nextOffset: z.number().optional(),
    }),
    // The app returns the whole history; paging happens in transform.
    query: () => ({}),
    input: z.strictObject({
      limit: z
        .number()
        .int()
        .min(1)
        .max(500)
        .default(100)
        .describe('Maximum number of expenses in this page.'),
      offset: z
        .number()
        .int()
        .min(0)
        .max(1_000_000)
        .default(0)
        .describe('nextOffset from the previous page; omit to start with the newest expense.'),
    }),
    transform: ({ limit, offset }, payload) => {
      if (!isRecord(payload) || !Array.isArray(payload.expenses)) {
        return payload;
      }
      const all = payload.expenses;
      // The page ends where the answer would outgrow the result cap, so nextOffset never skips
      // an expense that was cut; 1 KB stays free for the paging fields.
      // ponytail: the unpaged payments list shares the budget; past roughly 500 cash payments a
      // page holds a single expense and the cap cuts payments. Page payments if a flat gets there.
      const room =
        DEFAULT_MAX_BYTES - Buffer.byteLength(JSON.stringify({ ...payload, expenses: [] }));
      const page = fitPage(all.slice(offset, offset + limit), room - 1_000);
      const hasMore = offset + page.length < all.length;
      return {
        ...payload,
        expenses: page,
        total: all.length,
        hasMore,
        ...(hasMore ? { nextOffset: offset + page.length } : {}),
      };
    },
  }),
  defineTool({
    name: 'expense_create',
    title: 'Create an expense',
    description:
      'Add one expense, split by amounts (splits) or weights (splitShares). To change one use expense_update, to repay a debt payment_record. If someone else paid, the caller needs a share. To book a due fixed cost, send its id, nextDueAt, payer, amount and splits from recurring_get; this also advances it. Other members are notified.',
    route: 'POST /expenses',
    input: z
      .strictObject({
        amountCents: amountCents.describe(
          'Total: 1250 is 12.50 EUR, 1.250 KWD, and 1250 in currencies ManaWG keeps without decimals, such as JPY, HUF, IDR, COP, PKR and IQD.',
        ),
        description: description.describe('Short title shown in the expense list.'),
        category: expenseCategory
          .default('other')
          .describe(
            'Spending category; a fixed-cost booking keeps the category of the fixed cost.',
          ),
        splits: splitList
          .optional()
          .describe(
            'Debtor shares, one per member, summing to amountCents; send this or splitShares.',
          ),
        splitShares: shareList
          .optional()
          .describe(
            'Weights per participating member, turned into amounts for you; send this or splits.',
          ),
        paidByMemberId: uuid
          .optional()
          .describe(
            'Payer, a member id from flat_get; omit when the caller paid. Required for a fixed cost: its paidByMemberId.',
          ),
        currency: currency.describe(
          "ISO 4217 code; omit for the flat's currency, or when booking a fixed cost for that fixed cost's.",
        ),
        occurredAt: isoDateTime
          .optional()
          .describe('Purchase time, at most 2 days ahead and 5 years back; omit for now.'),
        imageUrl: imageUrl.describe(
          'URL of a receipt image already uploaded to this flat in the app; omit if none.',
        ),
        recurringExpenseId: uuid
          .optional()
          .describe(
            'Fixed cost this expense books, from recurring_list; omit for a normal expense.',
          ),
        expectedRecurringNextDueAt: isoDateTime
          .optional()
          .describe(
            'nextDueAt of that fixed cost from recurring_get, sent together with recurringExpenseId.',
          ),
        expectedRecurringUpdatedAt: isoDateTime
          .optional()
          .describe(
            'updatedAt of that fixed cost from recurring_get, so stale amounts or splits are not booked.',
          ),
      })
      .refine(
        (input) =>
          (input.recurringExpenseId === undefined) ===
          (input.expectedRecurringNextDueAt === undefined),
        {
          message: 'recurringExpenseId and expectedRecurringNextDueAt only together',
          path: ['recurringExpenseId'],
        },
      )
      // Without a payer the app books the caller, whoever the fixed cost names.
      .refine(
        (input) => input.recurringExpenseId === undefined || input.paidByMemberId !== undefined,
        {
          message: 'Booking a fixed cost needs paidByMemberId, as in recurring_get',
          path: ['paidByMemberId'],
        },
      )
      .refine((input) => (input.splits === undefined) !== (input.splitShares === undefined), {
        message: 'Send exactly one of splits and splitShares',
        path: ['splits'],
      }),
    // The app stores an amount per debtor only, so a split by shares is turned into amounts here.
    body: ({ splitShares, ...rest }) =>
      splitShares ? { ...rest, splits: splitByShares(rest.amountCents, splitShares, false) } : rest,
  }),
  defineTool({
    name: 'expense_update',
    title: 'Edit an expense',
    description:
      "Edit an expense the caller paid; send only what changes. To remove it use expense_delete. A new amountCents needs splits or splitShares; another member's settled share and a moved-out member's share cannot change. Pass updatedAt from expense_list as expectedUpdatedAt. A change of total, shares or date notifies members with a share.",
    route: 'PATCH /expenses/{id}',
    input: z
      .strictObject({
        id: uuid.describe('Expense to edit, from expense_list.'),
        description: description.optional().describe('New title; omit to keep it.'),
        category: expenseCategory.optional().describe('New category; omit to keep it.'),
        amountCents: amountCents
          .optional()
          .describe(
            "New total, smallest unit of the expense's own currency; omit to keep it unless you send splitShares.",
          ),
        splits: splitList
          .optional()
          .describe('All debtor shares, summing to the total; omit to keep them.'),
        splitShares: shareList
          .optional()
          .describe(
            'All weights, replacing the split; send amountCents with it, even if unchanged.',
          ),
        occurredAt: isoDateTime
          .optional()
          .describe('New purchase time, at most 2 days ahead and 5 years back; omit to keep it.'),
        expectedUpdatedAt: isoDateTime
          .optional()
          .describe('updatedAt from expense_list, to refuse an edit of a stale version.'),
        imageUrl: imageUrl.describe(
          'URL of a receipt image uploaded to this flat in the app; omit to keep the current one.',
        ),
      })
      .refine(
        (input) =>
          input.amountCents === undefined ||
          input.splits !== undefined ||
          input.splitShares !== undefined,
        { message: 'A new amountCents needs splits or splitShares', path: ['splits'] },
      )
      .refine((input) => input.splits === undefined || input.splitShares === undefined, {
        message: 'Send only one of splits and splitShares',
        path: ['splits'],
      })
      .refine((input) => input.splitShares === undefined || input.amountCents !== undefined, {
        message: 'splitShares needs amountCents, the total the weights are applied to',
        path: ['amountCents'],
      }),
    body: ({ id: _id, splitShares, amountCents, ...rest }) => ({
      ...rest,
      ...(amountCents === undefined ? {} : { amountCents }),
      ...(splitShares && amountCents !== undefined
        ? { splits: splitByShares(amountCents, splitShares, false) }
        : {}),
    }),
  }),
  defineTool({
    name: 'expense_delete',
    title: 'Delete an expense',
    description:
      'Permanently delete one expense and its splits. Use it for wrong or duplicate entries; to correct values use expense_update, to undo a cash payment payment_void. Payer or a debtor only, and not once a debtor other than the payer has a settled share. Members whose balance changes are notified.',
    route: 'DELETE /expenses/{id}',
    confirm: () => 'Delete this expense and its shares for the whole flat? This cannot be undone.',
    input: z.strictObject({
      id: uuid.describe('Expense to delete, from expense_list.'),
    }),
  }),
  defineTool({
    name: 'expense_split_update',
    title: 'Settle or reopen a split',
    description:
      'Mark one debtor share as paid back, or reopen it with settled false. For several shares use settlement_commit, for the whole net debt payment_record. Debtor or payer of the expense only. Settling is refused if the share exceeds what is still owed net, and notifies the other party; reopening notifies nobody.',
    route: 'POST /expenses/{id}/splits/{splitId}/settle',
    effect: 'update',
    input: z.strictObject({
      id: uuid.describe('Expense of the split, from expense_list.'),
      splitId: uuid.describe('Split id from that expense in expense_list.'),
      settled: z
        .boolean()
        .default(true)
        .describe('true marks the share as paid back, false reopens it.'),
    }),
  }),
  defineTool({
    name: 'settlement_preview',
    title: 'Preview a settlement',
    description:
      'Compute what one member owes another after flat-wide netting, and which splits a settlement would cover; changes nothing. Run it before settlement_commit or payment_record. netCents 0: nothing to pay that way in that currency (name a former flat currency for old debts). No splits (no_direct_splits): use payment_record. Can differ from balance_list. Caller must be one of the two.',
    route: 'GET /expenses/settle-batch',
    output: z.looseObject({
      currency: z.string(),
      netCents: z.number(),
      settleableCents: z.number(),
      remainingCents: z.number(),
      splits: z.array(
        z.looseObject({
          id: z.string(),
          expenseId: z.string(),
          amountCents: z.number(),
          offset: z.boolean().optional(),
        }),
      ),
    }),
    input: z.strictObject({
      fromMemberId: uuid.describe('Member who owes and pays, from flat_get.'),
      toMemberId: uuid.describe('Member who is owed, from flat_get.'),
      currency: currency.describe("ISO 4217 code of the debt; omit for the flat's currency."),
    }),
  }),
  defineTool({
    name: 'settlement_commit',
    title: 'Settle listed splits',
    description:
      'Mark the splits listed by settlement_preview as settled, moving no money. Pass that result unchanged as expected; if debts changed, preview again. It may cover only part of the net debt; use payment_record for all of it, expense_split_update for one share. Caller must be one of the two. Notifies the other member.',
    route: 'POST /expenses/settle-batch',
    effect: 'update',
    input: z.strictObject({
      fromMemberId: uuid.describe('Same fromMemberId as in the preview.'),
      toMemberId: uuid.describe('Same toMemberId as in the preview.'),
      currency: currency.unwrap().describe('currency of the preview result.'),
      expected: settlementPreview,
    }),
    body: ({ expected, ...rest }) => ({
      ...rest,
      // The app rejects unknown keys: keep only what it checks.
      expected: {
        currency: rest.currency,
        netCents: expected.netCents,
        settleableCents: expected.settleableCents,
        splits: expected.splits.map(({ id, amountCents, offset }) => ({
          id,
          amountCents,
          ...(offset ? { offset: true } : {}),
        })),
      },
    }),
  }),
  defineTool({
    name: 'payment_record',
    title: 'Record a cash payment',
    description:
      'Record cash already handed over for the whole current net debt between two members; ManaWG moves no money. Call settlement_preview first and pass netCents. To settle only listed splits use settlement_commit; to take an entry back payment_void. Caller must be one of the two. Notifies the other member.',
    route: 'POST /payments/manual',
    input: z.strictObject({
      fromMemberId: uuid.describe('Member who paid the cash, from flat_get.'),
      toMemberId: uuid.describe('Member who received the cash, from flat_get.'),
      currency: currency.describe(
        "currency of the preview result; omitted means the flat's currency.",
      ),
      expectedNetCents: z
        .number()
        .int()
        .min(1)
        .max(2_147_483_647)
        .describe(
          'netCents from settlement_preview for this pair; refused if the debt has changed.',
        ),
    }),
  }),
  defineTool({
    name: 'payment_void',
    title: 'Void a cash payment',
    description:
      'Void a recorded cash payment so that its debt is open again. Use it for a payment entered by mistake; to correct one, void it and use payment_record. To remove an expense use expense_delete. Only the two members of the payment may void it. It cannot be un-voided. Notifies the other member.',
    route: 'DELETE /payments/manual/{id}',
    confirm: () => 'Void this cash payment? The debt it settled is owed again.',
    input: z.strictObject({
      id: uuid.describe('paymentId from payment_record, or a payment id from expense_list.'),
    }),
  }),
  defineTool({
    name: 'balance_list',
    title: 'List debts owed to the caller',
    description:
      "List what others owe the caller from direct shares, per debtor and currency, before debts are netted across the flat. The app shows, settles and reminds of netted debts, whose amounts and pairs can differ: to say who owes whom now, use member_get with the caller's id, or settlement_preview for one pair.",
    route: 'GET /reminders/balances',
    output: z.looseObject({
      balances: z.array(
        z.looseObject({
          debtor_id: z.string(),
          debtor_name: z.string().nullable(),
          amount_cents: z.number(),
          currency: z.string(),
        }),
      ),
    }),
    input: z.strictObject({}),
  }),
  defineTool({
    name: 'reminder_list',
    title: 'List sent reminders',
    description:
      'List the payment reminders sent in the flat in the last 30 days, newest first, at most 50. Check it before reminder_send: a debtor can get one reminder per creditor and currency every 48 hours. For what can be reminded use settlement_preview.',
    route: 'GET /reminders',
    input: z.strictObject({}),
  }),
  defineTool({
    name: 'reminder_send',
    title: 'Send a payment reminder',
    description:
      'Remind one flatmate of a debt, only on explicit request. Check settlement_preview (debtor as fromMemberId) and reminder_list first. Creditor or admin only; once per 48 hours per pair and currency; refused if the debtor moved out or turned reminders off, or the flat-wide netted debts hold none for this pair. An admin reminding for someone else cannot preview that pair: skip the preview, the app checks the debt. Sends a push and keeps a history entry.',
    route: 'POST /reminders',
    confirm: () => 'Send this flatmate a payment reminder?',
    input: z.strictObject({
      debtorMemberId: uuid.describe(
        'Member to remind, from flat_get.',
      ),
      creditorMemberId: uuid.describe('Member who is owed, usually the caller, from flat_get.'),
      channel: z
        .enum(['push', 'inapp'])
        .describe(
          'push also emails the debtor if no push arrives; inapp skips that email but still pushes.',
        ),
      currency: currency.describe(
        "Currency of the debt, as in settlement_preview; omit for the flat's currency.",
      ),
    }),
  }),
  defineTool({
    name: 'import_preview',
    title: 'Preview an import',
    description:
      'Parse a CSV export from Splitwise, Splid, Tricount or Settle Up, or receipt text, without writing. Run it before import_commit; for a single expense use expense_create. Check conflicts and fuzzyNames, fix them with memberMapping and preview again. Returns payloadHash and memberMapping for the commit.',
    route: 'POST /imports/preview',
    effect: 'read',
    input: z.strictObject({
      source: importSource.describe(
        'Format of payload; ocr_text is text read from a receipt, tricount_csv an older Tricount export.',
      ),
      payload: z
        .string()
        .min(1)
        .max(5_242_880)
        .describe(
          'Unmodified file text, at most 5 MiB CSV or 1 MiB ocr_text and 2000 rows; HTTP requests cap at 4 MiB, so split larger files or use stdio.',
        ),
      memberMapping: z
        .record(z.string(), z.string().nullable())
        .optional()
        .describe(
          'Overrides from names in the file to member ids from flat_get; omitted or null names are matched automatically.',
        ),
    }),
  }),
  defineTool({
    name: 'import_commit',
    title: 'Commit an import',
    description:
      'Create the expenses of a previewed import once the user approves. Pass the same source and payload, and map every name in the imported rows. Non-admins can only import rows they paid or share in; check errors. Undo with import_undo using the returned importId. Other members are notified if anything was added.',
    route: 'POST /imports/commit',
    input: z.strictObject({
      source: importSource.describe('Same source as in import_preview.'),
      payload: z
        .string()
        .min(1)
        .max(5_242_880)
        .describe(
          'Same text as in import_preview, within its limits of 5 MiB CSV, 1 MiB ocr_text, 2000 rows and 4 MiB per HTTP request.',
        ),
      memberMapping: z
        .record(z.string(), uuid.nullable())
        .describe(
          'memberMapping from import_preview with every name mapped to a member id; null is allowed only for names in skipped rows.',
        ),
      previewPayloadHash: z
        .string()
        .optional()
        .describe('payloadHash from import_preview; required with skipIndexes.'),
      skipDuplicates: z
        .boolean()
        .default(true)
        .describe(
          'Skip rows already in the flat (same payer, amount, title and day); false creates duplicates.',
        ),
      skipIndexes: z
        .array(z.number().int().min(0).max(1_999))
        .default([])
        .describe('Zero-based positions in the parsed list of import_preview to leave out.'),
    }),
  }),
  defineTool({
    name: 'import_list',
    title: 'List undoable imports',
    description:
      'List up to 10 recent imports that can still be undone, newest first. Use it to find the id for import_undo after an earlier session; for new data use import_preview. Admins see all imports of the flat, other members only their own.',
    route: 'GET /imports',
    input: z.strictObject({}),
  }),
  defineTool({
    name: 'import_undo',
    title: 'Undo an import',
    description:
      "Permanently delete all expenses one import created; use expense_delete for a single one. Only the member who imported or an admin. Refused once a share other than the payer's is settled, or later payments already cover part of its debts. Balances change at once; nobody is notified. It cannot be redone.",
    route: 'DELETE /imports/{id}',
    confirm: () => 'Undo this import and delete the expenses it created?',
    input: z.strictObject({
      id: uuid.describe('importId from import_commit, or an id from import_list.'),
    }),
  }),
];
