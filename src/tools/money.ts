import { z } from 'zod';
import { DEFAULT_MAX_BYTES, fitPage, isRecord } from '../server/results.js';
import { defineTool } from './define.js';
import {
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
      .describe('netCents from the preview: the net debt in cents between the two members.'),
    settleableCents: z
      .number()
      .int()
      .min(0)
      .describe(
        'settleableCents from the preview: the part of the net debt the listed splits settle.',
      ),
    splits: z
      .array(
        z.looseObject({
          id: uuid.describe('Split id, from the preview splits list.'),
          amountCents: z
            .number()
            .int()
            .min(0)
            .describe('Amount of this split in cents, as listed in the preview.'),
          offset: z
            .boolean()
            .optional()
            .describe(
              'Copy offset from the preview when present: the split cancels a counter-debt.',
            ),
        }),
      )
      .max(500)
      .describe('The preview splits list, copied unchanged.'),
  })
  .describe(
    'The settlement_preview result for the same members and currency, passed back unchanged. It proves what the caller reviewed; extra keys such as remainingCents are ignored.',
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
    title: 'Read expenses and payments',
    description:
      "Lists the flat's expenses, newest first by occurredAt, each with its splits (debtorMemberId, amountCents, settledAt) and the recorded cash payments, one page at a time. Use it to find an expense, split or payment id, to check updatedAt before expense_update, or to review history. For what others owe the caller use balance_list, for the amount to settle between two members use settlement_preview. Read only. The answer carries expenses, payments, total (all expenses), hasMore and nextOffset; payments are returned in full on every page.",
    route: 'GET /expenses',
    // The app returns the whole history; paging happens in transform.
    query: () => ({}),
    input: z.strictObject({
      limit: z
        .number()
        .int()
        .min(1)
        .max(500)
        .default(100)
        .describe('Page size: how many expenses to return.'),
      offset: z
        .number()
        .int()
        .min(0)
        .default(0)
        .describe(
          'Number of newest expenses to skip. Pass the nextOffset of the previous page while hasMore is true.',
        ),
    }),
    transform: ({ limit, offset }, payload) => {
      if (!isRecord(payload) || !Array.isArray(payload.expenses)) {
        return payload;
      }
      const all = payload.expenses;
      // The page ends where the answer would outgrow the result cap, so nextOffset never skips
      // an expense that was cut; 1 KB stays free for the paging fields.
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
      'Creates one expense in the flat, paid by the caller or by paidByMemberId and divided into debtor splits whose sum must equal amountCents (otherwise splits_sum_mismatch). Give the split either as splits (exact cents per member) or as splitShares (weights 1 to 9 per member, for example by room size; the cents are worked out for you with largest-remainder rounding). Use it for a new purchase or for booking a due fixed cost; to change an existing expense use expense_update, to repay a debt use payment_record or settlement_commit. If someone else paid, the caller must carry a positive share (otherwise paid_by_must_include_caller). To book a due fixed cost send recurringExpenseId and expectedRecurringNextDueAt together (nextDueAt from recurring_get): the expense is created and the template advanced in one step. Side effects: posts a chat notice and notifies the other members by push, not the caller. The answer holds the created expense and a warning that is null when notifications went out normally.',
    route: 'POST /expenses',
    input: z
      .strictObject({
        amountCents: amountCents.describe(
          'Total price of the expense in cents, e.g. 1250 for 12.50.',
        ),
        description: description.describe(
          'Short title shown in the expense list, e.g. "Groceries".',
        ),
        category: expenseCategory
          .default('other')
          .describe('Spending category; use other when none fits.'),
        splits: splitList
          .optional()
          .describe(
            'Who owes what in cents. One entry per debtor, no duplicate members, amounts summing to amountCents. Send exactly one of splits and splitShares.',
          ),
        splitShares: shareList
          .optional()
          .describe(
            'Split by weights instead of cents: one entry per member who takes part, no duplicate members. The total is divided in proportion to the weights, the leftover cents going to the largest remainders (ties to the earlier entry). Send exactly one of splits and splitShares.',
          ),
        paidByMemberId: uuid
          .optional()
          .describe('Member who paid, from member_list. Omit when the caller paid.'),
        currency: currency.describe('Currency of the expense and its splits.'),
        occurredAt: isoDateTime
          .optional()
          .describe('When the purchase happened, ISO 8601 with offset. Omit for now.'),
        imageUrl: imageUrl.describe(
          'URL of a receipt image already uploaded to this flat in the ManaWG app. Omit unless you have one.',
        ),
        recurringExpenseId: uuid
          .optional()
          .describe(
            'Id of the fixed cost (recurring_list) this expense books. Send with expectedRecurringNextDueAt.',
          ),
        expectedRecurringNextDueAt: isoDateTime
          .optional()
          .describe(
            'nextDueAt of that fixed cost as read from recurring_get; the booking fails if it has moved.',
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
      .refine((input) => (input.splits === undefined) !== (input.splitShares === undefined), {
        message: 'Send exactly one of splits and splitShares',
        path: ['splits'],
      }),
    // The app stores cents per debtor only, so a split by shares is turned into cents here.
    body: ({ splitShares, ...rest }) =>
      splitShares ? { ...rest, splits: splitByShares(rest.amountCents, splitShares, false) } : rest,
  }),
  defineTool({
    name: 'expense_update',
    title: 'Edit an expense',
    description:
      'Edits an existing expense: description, category, total amount, splits (or splitShares) or receipt image. Only the payer may edit (otherwise not_payer). To remove an expense, use expense_delete. Send only the fields to change. A new amountCents needs the complete replacement splits in the same call (splits_required_with_amount), and the currency cannot be changed. To change only the weights of a split by shares, send splitShares together with the current total as amountCents. Splits that stay the same keep their settled state. Pass expectedUpdatedAt (updatedAt from expense_list) to refuse a stale edit: 409 expense_changed means read again and decide. Side effects: members whose share changed get a push, and the chat notice is refreshed when description or amount changes. The answer holds the updated expense.',
    route: 'PATCH /expenses/{id}',
    input: z
      .strictObject({
        id: uuid.describe('Id of the expense to edit, from expense_list.'),
        description: description.optional().describe('New title. Omit to keep the current one.'),
        category: expenseCategory
          .optional()
          .describe('New category. Omit to keep the current one.'),
        amountCents: amountCents
          .optional()
          .describe(
            'New total in cents. Omit to keep the current total; when set, splits or splitShares must be sent too, and splitShares needs it.',
          ),
        splits: splitList
          .optional()
          .describe(
            'Complete replacement list of debtor shares in cents, summing to the (new) total. Omit to keep the current splits. Not together with splitShares.',
          ),
        splitShares: shareList
          .optional()
          .describe(
            'Complete replacement split by weights (1 to 9 per member); the cents are computed from amountCents, which must be sent with it (use the current total from expense_list when it does not change). Not together with splits.',
          ),
        expectedUpdatedAt: isoDateTime
          .optional()
          .describe(
            'updatedAt of the expense as last read from expense_list; guards against editing a stale version.',
          ),
        imageUrl: imageUrl.describe(
          'URL of a receipt image already uploaded to this flat in the ManaWG app. Omit to keep the current image.',
        ),
      })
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
      "Permanently deletes one expense with its splits and removes its chat notice; this cannot be undone. Use it only for typos, duplicates or invented entries; to correct values use expense_update, to take back a cash payment use payment_void. Allowed for the payer or any debtor of the expense (otherwise not_owner). Refused with 409 expense_has_settled_shares when another debtor's share was already settled. Members whose balance changes are notified by push.",
    route: 'DELETE /expenses/{id}',
    confirm: () => 'Delete this expense and its shares for the whole flat? This cannot be undone.',
    input: z.strictObject({
      id: uuid.describe('Id of the expense to delete, from expense_list.'),
    }),
  }),
  defineTool({
    name: 'expense_split_update',
    title: 'Mark a split as settled',
    description:
      'Marks one debtor share of an expense as settled (the person paid it back in cash), or reopens it with settled false; the expense itself stays unchanged. Use it for a single share; to settle several shares between two members use settlement_preview then settlement_commit, to settle the whole net debt use payment_record. Only the debtor or the payer of that expense may call it (otherwise not_split_party). Settling is refused with 409 split_already_offset when the share is larger than what the debtor still owes net, and split_not_found when the split id does not belong to the expense. Settling notifies the other party; reopening does not. The answer holds the split.',
    route: 'POST /expenses/{id}/splits/{splitId}/settle',
    effect: 'update',
    input: z.strictObject({
      id: uuid.describe('Id of the expense the split belongs to, from expense_list.'),
      splitId: uuid.describe(
        'Id of the split to change, from the splits of that expense in expense_list.',
      ),
      settled: z
        .boolean()
        .default(true)
        .describe(
          'true marks the share as paid back; false reopens a share that was settled by mistake.',
        ),
    }),
  }),
  defineTool({
    name: 'settlement_preview',
    title: 'Preview a settlement',
    description:
      'Computes, without changing anything, what settling the debt from fromMemberId to toMemberId would cover: netCents (net debt), settleableCents, remainingCents and the affected splits. Call it before settlement_commit (pass the result as expected) or payment_record (use netCents as expectedNetCents). For a quick overview of what others owe the caller use balance_list instead. The caller must be one of the two members (otherwise not_party_to_debt); both must be active in the flat (member_not_in_wg).',
    route: 'GET /expenses/settle-batch',
    input: z.strictObject({
      fromMemberId: uuid.describe('Member who owes the money and pays, from member_list.'),
      toMemberId: uuid.describe('Member who is owed the money and receives it, from member_list.'),
      currency: currency.describe('Currency of the debt to preview.'),
    }),
  }),
  defineTool({
    name: 'settlement_commit',
    title: 'Commit a settlement',
    description:
      'Marks the open splits listed by a settlement_preview as settled in one step, for the debt from fromMemberId to toMemberId. Run settlement_preview first and pass its result unchanged as expected; if the debts changed in between, the call fails with 409 settlement_changed, then preview again. Use it to settle several shares at once; for one share use expense_split_update, to record a cash payment over the whole net debt use payment_record. The caller must be one of the two members (otherwise not_party_to_debt). Moves no money. Notifies the other member and writes an audit entry.',
    route: 'POST /expenses/settle-batch',
    effect: 'update',
    input: z.strictObject({
      fromMemberId: uuid.describe(
        'Member who owes the money and pays; same value as in the preview.',
      ),
      toMemberId: uuid.describe('Member who is owed the money; same value as in the preview.'),
      currency: currency
        .unwrap()
        .describe(
          'Currency of the debt to settle. Debts in different currencies are settled separately.',
        ),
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
      'Records a cash payment that already happened over the whole current net debt from fromMemberId to toMemberId; ManaWG moves no money. Use it once the debt was handed over; to mark only selected shares use settlement_commit or expense_split_update, to take a wrong entry back use payment_void. The caller must be one of the two members (otherwise not_party_to_debt), both active in the flat (member_not_in_wg). expectedNetCents guards against a changed debt: 409 settlement_changed means run settlement_preview again. Notifies the other member and writes an audit entry.',
    route: 'POST /payments/manual',
    input: z.strictObject({
      fromMemberId: uuid.describe('Member who paid the cash and owed the money, from member_list.'),
      toMemberId: uuid.describe('Member who received the cash, from member_list.'),
      currency: currency.describe('Currency of the debt that was paid.'),
      expectedNetCents: z
        .number()
        .int()
        .min(1)
        .max(2_147_483_647)
        .describe(
          'netCents from settlement_preview for the same members and currency: the net debt in cents you expect to settle.',
        ),
    }),
  }),
  defineTool({
    name: 'payment_void',
    title: 'Void a cash payment',
    description:
      'Voids a recorded cash payment so the debt is open again afterwards. Use it when a payment was entered by mistake; to correct one, void it and record it again with payment_record. To remove an expense use expense_delete instead. Only one of the two members of the payment may void it (otherwise not_party_to_debt); payment_not_found when it does not exist, 409 payment_voided when it was already voided. Notifies the other member and writes an audit entry.',
    route: 'DELETE /payments/manual/{id}',
    confirm: () => 'Void this cash payment? The debt it settled is owed again.',
    input: z.strictObject({
      id: uuid.describe('Id of the payment to void, from the payments list of expense_list.'),
    }),
  }),
  defineTool({
    name: 'balance_list',
    title: 'Read open balances',
    description:
      'Lists what other members currently owe the caller (creditor view), one entry per debtor and currency with debtor_id, debtor_name, amount_cents (cents), currency and oldest_age_days. Read only. Use it to find who to remind with reminder_send; the result is empty when nobody owes the caller. It does not show what the caller owes or debts between other members (use flat_summary), and gives no settlement detail (use settlement_preview).',
    route: 'GET /reminders/balances',
    input: z.strictObject({}),
  }),
  defineTool({
    name: 'reminder_list',
    title: 'Read the reminder history',
    description:
      'Lists the payment reminders sent in the flat in the last 30 days, newest first, at most 50, each with channel, message, amountCents, currency, oldestDebtAgeDays and sentAt. Read only. Use it to check whether a reminder went out recently before calling reminder_send (which has a 48 h cooldown per debtor); for who owes the caller money use balance_list.',
    route: 'GET /reminders',
    input: z.strictObject({}),
  }),
  defineTool({
    name: 'reminder_send',
    title: 'Send a payment reminder',
    description:
      'Sends one flatmate a payment reminder for an open debt to the creditor and stores it in the reminder history. It contacts a person, so only on an explicit request; check balance_list for the debt and reminder_list for earlier reminders first. Only the creditor or an admin may send (otherwise not_creditor). Fails with no_open_debt when the debtor owes nothing in that currency, debtor_opted_out when the debtor turned reminders off, reminder_cooldown within 48 h of the previous reminder for the same pair, and reminder_rate_limited when the caller sends too many. The message text is generated by ManaWG. A push that could not be delivered falls back to an email to the debtor; inapp does not.',
    route: 'POST /reminders',
    confirm: () => 'Send this flatmate a payment reminder?',
    input: z.strictObject({
      debtorMemberId: uuid.describe(
        'Member who owes the money and receives the reminder, from the debtor_id of balance_list.',
      ),
      creditorMemberId: uuid.describe(
        'Member who is owed the money, usually the caller; admins may send for others.',
      ),
      channel: z
        .enum(['push', 'inapp'])
        .describe(
          'How to deliver: push sends a push notification (email fallback if undeliverable), inapp shows it only inside the app.',
        ),
      currency: currency.describe(
        'Currency of the debt to remind about, matching the currency in balance_list.',
      ),
    }),
  }),
  defineTool({
    name: 'import_preview',
    title: 'Preview an import',
    description:
      'Dry-run parse of expense data exported from another app (Splitwise, Splid, Tricount or Settle Up CSV) or pasted receipt text, without writing anything. Call this first, then import_commit with the same source and payload. Returns parsed (expense rows), payloadHash, memberMapping (file name to member id or null), conflicts (names still unmapped), members (active members of the flat), rejected (rows that could not be parsed) and fuzzyNames (names matched only approximately; check them). Names are matched to members automatically, and any entry you pass in memberMapping overrides that match. Rate limit: 10 previews per hour per member.',
    route: 'POST /imports/preview',
    effect: 'read',
    input: z.strictObject({
      source: importSource.describe(
        'Format of payload: splitwise_csv (Splitwise export), splid_csv (Splid export), tricount_csv (older Tricount exports; Tricount dropped export in 2024), settleup_csv (Settle Up export) or ocr_text (text read from a receipt or screenshot).',
      ),
      payload: z
        .string()
        .min(1)
        .describe(
          'The complete file or text content as one string, unmodified (max 5 MiB for CSV, 1 MiB for ocr_text, 2000 rows). Pass the identical string to import_commit.',
        ),
      memberMapping: z
        .record(z.string(), z.string().nullable())
        .optional()
        .describe(
          'Optional overrides that map a name exactly as written in the file to a member id from member_list, or null for no member. Omit it to rely on automatic name matching, then repeat the call with corrections for entries in conflicts or fuzzyNames.',
        ),
    }),
  }),
  defineTool({
    name: 'import_commit',
    title: 'Commit an import',
    description:
      'Create the expenses from an import for real, after the user has reviewed import_preview. Use import_preview first and pass the same source, payload and the final memberMapping; do not use this to add a single expense (use expense_create). To take back a whole import use import_undo with the returned importId (find earlier ones with import_list); expense_delete removes single expenses only. Other members get one notification when at least one expense was created. Returns importId (pass it to import_undo), inserted, skipped, errors ({ index, reason } per row that was not created, such as payer_unmapped or paid_by_must_include_caller) and warning (null or a notification delivery problem). Non-admins can only import rows they paid or share in. Fails with mapping_incomplete (plus conflicts) if a name is unmapped, payload_changed if previewPayloadHash does not match payload, preview_hash_required if skipIndexes is set without previewPayloadHash. Rate limit: 3 commits per hour per member.',
    route: 'POST /imports/commit',
    input: z.strictObject({
      source: importSource.describe('Same value as in the import_preview call.'),
      payload: z
        .string()
        .min(1)
        .describe('Same unmodified string as in the import_preview call; it is parsed again.'),
      memberMapping: z
        .record(z.string(), uuid.nullable())
        .describe(
          'Complete mapping from every name in the file to a member id from member_list or import_preview members, or null for rows to leave out. Start from the memberMapping returned by import_preview; unmapped names fail with mapping_incomplete.',
        ),
      previewPayloadHash: z
        .string()
        .optional()
        .describe(
          'payloadHash returned by import_preview. Guards against committing different data than was previewed (payload_changed); required when skipIndexes is non-empty.',
        ),
      skipDuplicates: z
        .boolean()
        .default(true)
        .describe(
          'Skip rows that match an expense already in the flat (same payer, amount, description and date), so re-importing a file is safe. Set false only to deliberately create duplicates. Defaults to true.',
        ),
      skipIndexes: z
        .array(z.number().int().min(0))
        .default([])
        .describe(
          'Zero-based indexes into the parsed array from import_preview for rows the user does not want imported. Defaults to none.',
        ),
    }),
  }),
  defineTool({
    name: 'import_list',
    title: 'List imports that can be undone',
    description:
      'List the latest imports (up to 10, newest first) that import_undo can still take back, each with id, source, startedAt, inserted (expenses created) and importedByMemberId. Use it to find the importId of an import_commit from an earlier session; imports with settled shares are left out. Admins see all imports of the flat, other members only their own. Read-only. For the preview of new data use import_preview.',
    route: 'GET /imports',
    input: z.strictObject({}),
  }),
  defineTool({
    name: 'import_undo',
    title: 'Undo an import',
    description:
      'Delete every expense that one import_commit created, in a single step. Use it when an import was wrong or went into the wrong flat; to remove a single expense use expense_delete. Allowed for the member who ran the import or an admin (otherwise 403 not_owner). Fails with 409 import_settled once a payment was completed since the import or a share of someone other than the payer is settled, and with 404 import_not_found for an unknown id. The expenses are deleted permanently and balances change immediately for all members; nobody is notified, but an audit entry is written. Returns removed (number of expenses deleted). Cannot be redone: committing the same file again creates the expenses as new ones.',
    route: 'DELETE /imports/{id}',
    confirm: () => 'Undo this import and delete the expenses it created?',
    input: z.strictObject({
      id: uuid.describe('The importId returned by import_commit, or an id from import_list.'),
    }),
  }),
];
