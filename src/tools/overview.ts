import { z } from 'zod';
import { defineTool } from './define.js';
import { currency, timeZone } from './fields.js';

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
      "List the flats the account is an active member of, with the caller's memberId in each. Use it when the account may have several flats and pass the code of the wanted one as wgCode to other tools. For the members of one flat use flat_get.",
    route: 'GET /mine',
    output: z.looseObject({
      wgs: z.array(
        z.looseObject({
          id: z.string(),
          name: z.string(),
          code: z.string(),
          memberId: z.string(),
          // Absent on servers that only know the euro.
          currency: z.string().optional(),
          // Absent on servers that only know Europe/Berlin.
          timeZone: z.string().optional(),
        }),
      ),
    }),
    input: z.strictObject({}),
    scope: 'account',
  }),
  defineTool({
    name: 'flat_get',
    title: 'Get flat and members',
    description:
      "Get the flat with its currency (wg.currency, EUR if absent) and time zone (wg.timeZone, Europe/Berlin if absent), members with ids and the caller's currentMember.memberId. Call it first to turn names into the member ids other tools take. Members include people who moved out, unmarked: flat_export with sections members shows their deactivatedAt. For balances use flat_summary.",
    route: 'GET /',
    output: z.looseObject({
      wg: z.looseObject({
        id: z.string(),
        name: z.string(),
        shareCode: z.string(),
        currency: z.string().optional(),
        timeZone: z.string().optional(),
      }),
      members: z.array(z.looseObject({ id: z.string(), name: z.string() })),
      currentMember: z.looseObject({ memberId: z.string(), name: z.string() }),
    }),
    input: z.strictObject({}),
  }),
  defineTool({
    name: 'flat_summary',
    title: 'Get flat dashboard',
    description:
      "Get balances, spending, shopping and chores at a glance; use expense_list, shopping_list or chore_list for full lists. balanceCents is each member's net per currency (positive: is owed), not who owes whom; paidCents minus owedCents is not that net. dueChores holds every chore, so check its overdue flag.",
    route: 'GET /dashboard',
    input: z.strictObject({}),
  }),
  defineTool({
    name: 'activity_list',
    title: 'List recent activity',
    description:
      'List recent events in the flat, plus up to 6 reminders about chores, posts and shopping left open too long. Use it to see what happened and who did it; use flat_summary for balances and totals. It has no filters or cursor; for older history use flat_export.',
    route: 'GET /activity',
    input: z.strictObject({
      limit: z
        .number()
        .int()
        .min(80)
        .max(320)
        .optional()
        .describe(
          'How many of the newest timeline entries to return; omit for 80. Reminders are not counted.',
        ),
    }),
  }),
  defineTool({
    name: 'flat_export',
    title: 'Export flat data',
    description:
      "Export the flat's stored data, as JSON with any sections or as CSV with exactly one. Use it for backups or bulk analysis; for everyday reads use the list tools such as expense_list. CSV arrives as text in content, with amounts in currency units, not the smallest unit.",
    route: 'GET /export',
    input: z
      .strictObject({
        format: z
          .enum(['json', 'csv'])
          .default('json')
          .describe('json can hold several sections, csv exactly one.'),
        section: exportSection
          .optional()
          .describe('The section for format csv; omit for expenses.'),
        sections: z
          .array(exportSection)
          .min(1)
          .optional()
          .describe('The sections for format json; omit for all of them.'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100_000)
          .optional()
          .describe('Maximum rows per section, members excepted; omit for all rows.'),
        offset: z
          .number()
          .int()
          .min(0)
          .max(10_000_000)
          .optional()
          .describe('Rows to skip in each section except members; omit to start at the first.'),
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
    title: 'Create a flat',
    description:
      'Create a new flat with the caller as its first member and admin. Use flat_list to see existing flats and flat_update to rename one. Pass the returned wg.shareCode as wgCode to work in the new flat. People cannot join with that code; invite them with invite_create or invite_email.',
    route: 'POST /',
    scope: 'account',
    input: z.strictObject({
      name: z
        .string()
        .trim()
        .min(1)
        .max(100)
        .describe('Name of the new flat, for example "Elm Street 4".'),
      creatorName: z
        .string()
        .trim()
        .min(1)
        .max(80)
        .describe("The caller's name inside this flat, shown to flatmates."),
      currency: currency.describe(
        'ISO 4217 code the flat keeps its books in; omit for EUR. Check wg.currency in the answer.',
      ),
      timeZone: timeZone.describe(
        "IANA time zone the flat lives in, for example America/New_York; the user's own unless they say otherwise. Omit for Europe/Berlin. Check wg.timeZone in the answer.",
      ),
    }),
  }),
  defineTool({
    name: 'flat_update',
    title: 'Change flat name, currency or time zone (admin)',
    description:
      'Change the name, currency or time zone of the flat. Admins only, nobody is notified. A new currency applies to new entries only: nothing is converted, open debts keep theirs, and fixed costs go on booking in theirs until deleted and created again with a new amount. Check wg.currency in the answer; absent means this server keeps EUR. A new time zone decides what is due today and when reminders go out; chores, absences and fixed costs keep their day and hour. To move a member out use member_update.',
    route: 'PATCH /',
    idempotent: true,
    input: z
      .strictObject({
        name: z
          .string()
          .trim()
          .min(1)
          .max(100)
          .optional()
          .describe('New name of the flat; omit to keep it.'),
        currency: currency.describe('New ISO 4217 code for new entries; omit to keep it.'),
        timeZone: timeZone.describe('New IANA time zone; omit to keep it.'),
      })
      .refine(
        (input) =>
          input.name !== undefined || input.currency !== undefined || input.timeZone !== undefined,
        { message: 'Send name, currency or timeZone', path: ['name'] },
      ),
  }),
];
