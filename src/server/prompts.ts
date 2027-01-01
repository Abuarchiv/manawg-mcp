import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { ToolsetName } from '../tools/toolsets.js';

type PromptArgs = Record<string, string | undefined>;

export type PromptDef = {
  name: string;
  title: string;
  description: string;
  args: z.ZodType<PromptArgs>;
  /** Tool groups the prompt calls; it is only offered when all of them are registered. */
  toolsets: readonly ToolsetName[];
  render: (args: PromptArgs) => string;
};

const noArgs = z.strictObject({});

export const PROMPT_DEFS: PromptDef[] = [
  {
    name: 'daily_brief',
    title: 'Daily flat brief',
    description: 'Sums up money, shopping, chores, the coming week and items left open.',
    args: z.strictObject({ focus: z.string().max(200).optional() }),
    toolsets: ['calendar'],
    render: (args) => `Write a short daily brief for the flat.

1. Call flat_summary for balances, spending, open shopping and chores; check each chore's overdue flag.
2. Call activity_list for recent changes and for items left open too long.
3. Call event_list from today to seven days ahead, and absence_list.

Answer in the language of the conversation, in at most 10 bullets: money, shopping, chores due or overdue, events and absences of the coming week, items left open. Balances are net per member: do not turn them into "A owes B". Take every bullet from a tool result and say when something is missing.${args.focus ? `\n\nThe user wants to focus on: ${args.focus}` : ''}`,
  },
  {
    name: 'shopping_run',
    title: 'Plan a shopping run',
    description: 'Turns the shopping list and low supplies into one checklist for the shop.',
    args: noArgs,
    toolsets: ['shopping', 'supplies'],
    render: () => `Plan a shopping run for the flat.

1. Call shopping_list for the open items.
2. Call supply_list for the supplies that are low (quantity at or below threshold).

Answer in the language of the conversation with one checklist grouped by shop or category: every open item with its quantity, then low supplies that are not on the list yet, marked as such. Change nothing while planning. After the run, when the user says what was bought, tick those items off with shopping_update.`,
  },
  {
    name: 'payment_reminder',
    title: 'Draft a payment reminder',
    description: 'Drafts a friendly reminder for money owed to you. Nothing is sent.',
    args: z.strictObject({ tone: z.string().max(200).optional() }),
    toolsets: ['money'],
    render: (args) => `Draft a payment reminder for a flatmate who owes the user money.

1. Call flat_get for the members and the user's own member id, and flat_summary for the currencies with balances.
2. Call settlement_preview with the debtor as fromMemberId and the user as toMemberId, for the flatmate the user names or else for each one, and for each of those currencies. netCents above 0 is what that flatmate owes after netting debts across the flat; only such a debt can be reminded, and not one of a flatmate who moved out.
3. Call reminder_list for reminders already sent; a pair can be reminded once every 48 hours.

Draft one short, friendly message for the debtor the user names, or ask which one: the amount per currency and a neutral reason, without blame.${args.tone ? ` Tone: ${args.tone}.` : ''}

Return only the draft. Send it with reminder_send only after the user explicitly agrees.`,
  },
  {
    name: 'settlement_plan',
    title: 'Plan how to settle up',
    description:
      'Works out what you owe and are owed, as the app would settle it. Changes nothing.',
    args: noArgs,
    toolsets: ['money'],
    render: () => `Work out how the user can settle up with the flat.

1. Call flat_get for the members and the user's own member id.
2. Call flat_summary to see which currencies have balances: a flat that changed its currency can have old debts in the former one.
3. For every other member and each of those currencies, call settlement_preview twice with that currency: with the user as fromMemberId, and with the user as toMemberId. netCents is what is owed in that direction, in the currency's smallest unit.

Answer in the language of the conversation with a table of from, to, amount and currency, leaving out pairs with nothing owed; never add up different currencies. settlement_preview only covers pairs with the user: do not derive debts between two other members from flat_summary balances. Change nothing. Recording a cash payment (payment_record) or settling splits (settlement_commit) needs the user's explicit go-ahead and a fresh settlement_preview.`,
  },
];

export function registerPrompt(server: McpServer, def: PromptDef): void {
  server.registerPrompt(
    def.name,
    { title: def.title, description: def.description, argsSchema: def.args },
    (args) => ({
      messages: [
        {
          role: 'user' as const,
          content: {
            type: 'text' as const,
            text: def.render(args),
          },
        },
      ],
    }),
  );
}
