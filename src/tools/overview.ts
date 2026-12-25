import { z } from 'zod';
import { defineTool } from './define.js';

const exportSection = z.enum([
  'members',
  'expenses',
  'expensePayments',
  'recurringExpenses',
  'shoppingItems',
  'chores',
  'choreCompletions',
  'inventory',
  'absences',
  'announcements',
  'announcementComments',
  'events',
  'chatMessages',
  'auditEvents',
]);

export const overviewTools = [
  defineTool({
    name: 'flat_list',
    title: 'List your flats',
    description:
      'Lists every flat the signed-in account is an active member of, each with id, name, share code (code) and your memberId in it. Use it first when the account belongs to several flats, then pass the chosen code as wgCode to every flat-scoped tool; flat_list and flat_create work on the account and take no wgCode. To see the members and details of one flat, call flat_get instead. Read-only.',
    route: 'GET /mine',
    input: z.strictObject({}),
    scope: 'account',
  }),
  defineTool({
    name: 'flat_get',
    title: 'Flat overview',
    description:
      'Returns the manifest of the connected flat: wg (id, name, shareCode, createdAt), members (id, name, color) and currentMember (your memberId and name). Call it at the start of a task to resolve member names to the member ids that all other tools take. For balances, spending and open items use flat_summary; to list the other flats of the account use flat_list. Read-only; any member may call it.',
    route: 'GET /',
    input: z.strictObject({}),
  }),
  defineTool({
    name: 'flat_summary',
    title: 'Read the dashboard',
    description:
      'Returns the compact overall picture of the flat in one call: balances, spendByDay, spending totals in cents (per currency in totalSpendByCurrency, weekSpendByCurrency, monthSpendByCurrency), openShoppingCount, openShoppingTop, dueChores, activity, latestAnnouncement, myOpenAnnouncements, dueRecurringExpenses, absentMembers and wgHealth setup state. Use it for a quick status check; for full lists use the dedicated tools such as expense_list, shopping_list or chore_list, and for the event history use activity_list. Read-only; limited to 60 reads per minute per member (error rate_limited).',
    route: 'GET /dashboard',
    input: z.strictObject({}),
  }),
  defineTool({
    name: 'activity_list',
    title: 'Read the activity feed',
    description:
      'Returns the newest timeline entries of the flat, 80 by default and up to 320 with limit, plus active reminders. Timeline entries cover expenses, shopping, announcements, chore completions, recurring costs, absences and audit events. Reminders (kind, title, detail, href; top 6, independent of limit) cover open shopping items, overdue chores and open announcements. Use it to see what happened recently and who did it. There are no filters and no cursor; for older history use flat_export, for current totals and balances use flat_summary. Read-only; any member of the connected flat may call it.',
    route: 'GET /activity',
    input: z.strictObject({
      limit: z
        .number()
        .int()
        .min(80)
        .max(320)
        .optional()
        .describe(
          'Number of timeline entries to return, from 80 to 320; reminders are not counted. Values below 80 are rejected, because the app raises them to 80 anyway. Omit for the default of 80.',
        ),
    }),
  }),
  defineTool({
    name: 'flat_export',
    title: 'Export flat data',
    description:
      'Exports the stored data of the flat for backup or analysis. With format json (default) it returns the requested sections, or all of them when sections is omitted; with format csv it returns exactly one section (expenses when omitted) as { contentType, content }. Members are never paged; limit and offset page every other section. Use the specific list tools for everyday reads and this one only for bulk dumps. Read-only; limited to 20 exports per hour per member (error rate_limited).',
    route: 'GET /export',
    input: z
      .strictObject({
        format: z
          .enum(['json', 'csv'])
          .default('json')
          .describe('Output format. json can hold several sections, csv exactly one.'),
        section: exportSection
          .optional()
          .describe('Only for format csv: the one section to export. Defaults to expenses.'),
        sections: z
          .array(exportSection)
          .min(1)
          .optional()
          .describe('Only for format json: the sections to include. Omit to export all sections.'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100_000)
          .optional()
          .describe(
            'Maximum rows per section. Omit to return all rows. Members are never limited.',
          ),
        offset: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe('Rows to skip per section, for paging together with limit. Defaults to 0.'),
      })
      .refine(
        // The app ignores the parameter that does not belong to the format; refuse it instead.
        ({ format, section, sections }) =>
          format === 'csv' ? sections === undefined : section === undefined,
        {
          message:
            'Pass sections with format json and section with format csv, not the other way round.',
        },
      ),
    query: (input) => ({
      format: input.format,
      ...(input.format === 'csv'
        ? { section: input.section }
        : { sections: input.sections?.join(',') }),
      limit: input.limit,
      offset: input.offset,
    }),
  }),
  defineTool({
    name: 'flat_create',
    title: 'Create a new flat',
    description:
      'Create a new, separate flat with the caller as its first member and admin. Use it only when the user wants a new flat; to change an existing flat use flat_update, to see the flats the account already belongs to use flat_list. Works on the account level, so wgCode is not needed. Returns wg { id, shareCode, name } and creator { id, name }; pass shareCode as wgCode to other tools to work in the new flat. The share code only addresses the flat in tools; people cannot join with it, so to add flatmates create an invite link with invite_create or send one with invite_email. Fails with account_deletion_pending if the account is being deleted and with wg_create_rate_limited after 10 creations per hour from one IP address.',
    route: 'POST /',
    scope: 'account',
    input: z.strictObject({
      name: z
        .string()
        .trim()
        .min(1)
        .max(100)
        .describe('Display name of the flat, for example "Elm Street 4".'),
      creatorName: z
        .string()
        .trim()
        .min(1)
        .max(80)
        .describe(
          "Name the caller goes by inside this flat; other members see it on expenses, chores and chat. Does not change the account's name in other flats.",
        ),
    }),
  }),
  defineTool({
    name: 'flat_update',
    title: 'Change flat settings (admin)',
    description:
      'Rename the flat. The name is the only flat setting this can change. Admins only (otherwise not_admin). The new name shows for all members immediately and can be reverted by renaming again. Does not change the share code, members or invitations. For a member moving out use member_update, for your own preferences notification_settings_update, to create a new flat use flat_create.',
    route: 'PATCH /',
    idempotent: true,
    input: z.strictObject({
      name: z
        .string()
        .trim()
        .min(1)
        .max(100)
        .describe('New display name of the flat, replacing the current one.'),
    }),
  }),
];
