import { z } from 'zod';
import { defineTool } from './define.js';
import { uuid } from './fields.js';

const notifyFlags = z.strictObject({
  pushOptIn: z
    .boolean()
    .optional()
    .describe(
      'Push master switch; false deletes your stored push subscriptions, true subscribes no device.',
    ),
  notifyAnnouncements: z
    .boolean()
    .optional()
    .describe('Push for announcements and for new flatmates joining.'),
  notifyChores: z.boolean().optional().describe('Push for chores.'),
  notifyExpenses: z.boolean().optional().describe('Push for expenses and payments.'),
  notifyShopping: z.boolean().optional().describe('Push for the shopping list.'),
  notifyInventory: z.boolean().optional().describe('Push for the inventory.'),
  notifyReminders: z
    .boolean()
    .optional()
    .describe('Payment reminders from flatmates; false stops them from sending you any.'),
  notifyChat: z
    .boolean()
    .optional()
    .describe('Older on/off chat switch, ignored when notifyChatLevel is sent.'),
  notifyChatLevel: z
    .enum(['all', 'mentions', 'off'])
    .optional()
    .describe('Which chat messages send you a push; mentions means only those mentioning you.'),
  choreReminderLeadDays: z
    .union([z.literal(0), z.literal(1)])
    .optional()
    .describe('First reminder for your chores: 0 on the due day, 1 also the day before.'),
  notifyEvents: z.boolean().optional().describe('Push for calendar events.'),
  notifyStatementEmail: z
    .boolean()
    .optional()
    .describe('Emails with your monthly statement and your balances after moving out.'),
  quietStartHour: z
    .number()
    .int()
    .min(0)
    .max(23)
    .nullable()
    .optional()
    .describe("Hour in the flat's time zone when quiet hours begin; null clears it."),
  quietEndHour: z
    .number()
    .int()
    .min(0)
    .max(23)
    .nullable()
    .optional()
    .describe("Hour in the flat's time zone when quiet hours end; null clears it."),
});

export const memberTools = [
  defineTool({
    name: 'member_list',
    title: 'List members',
    description:
      "List the members of the flat, including moved-out ones, with their active and admin state. Use it to see who has moved out or who is admin; for member ids alone flat_get is enough, and for one member's open debts use member_get.",
    route: 'GET /members',
    input: z.strictObject({
      limit: z
        .number()
        .int()
        .min(1)
        .max(500)
        .optional()
        .describe('Page size; omit to get the whole roster.'),
      offset: z
        .number()
        .int()
        .min(0)
        .max(500)
        .optional()
        .describe('Number of members to skip, in join order.'),
    }),
  }),
  defineTool({
    name: 'member_get',
    title: 'Get a member and open debts',
    description:
      'Read one member, their open debts with each other member after flat-wide netting, and whether moving them out would email them a final overview (shown only to that member or an admin). Use it before member_update to see what money stays open. For the net balance of every member use flat_summary.',
    route: 'GET /members/{id}',
    input: z.strictObject({
      id: uuid.describe('Id of the member, from flat_get.'),
    }),
  }),
  defineTool({
    name: 'member_update',
    title: 'Move a member out or back in',
    description:
      'Move a member out (active false: yourself, or others as admin) or back in (true: admin only); an admin cannot be moved out. Moving out unassigns their chores, deletes current and future absences, ends their access and push, and may email them their open balances. Debts and history stay. Check member_get first.',
    route: 'PATCH /members/{id}',
    idempotent: true,
    confirm: ({ active }) =>
      active
        ? undefined
        : 'Move this member out? They lose access, their chores are unassigned and they may get an email.',
    input: z.strictObject({
      id: uuid.describe('Id of the member, from flat_get.'),
      active: z.boolean().describe('false moves the member out, true brings them back.'),
    }),
  }),
  defineTool({
    name: 'invite_create',
    title: 'Create an invite link',
    description:
      'Create an invite link, valid 14 days for up to 10 joins; the only way for flatmates to join, as the share code just addresses the flat. To email it use invite_email. Each call makes a new link, up to 20 active ones. Its url lets anyone join: give it only to the user, never post it in chat or notes, and it cannot be read again.',
    route: 'POST /invites',
    input: z.strictObject({}),
  }),
  defineTool({
    name: 'invite_list',
    title: 'List active invite links',
    description:
      'List invite links that still work, newest first, with their creator, expiry and use count. Use it to find the id for invite_revoke or to see whether a link was used. It never returns the link URL, so replace a lost link with invite_create.',
    route: 'GET /invites',
    input: z.strictObject({}),
  }),
  defineTool({
    name: 'invite_revoke',
    title: 'Revoke an invite link',
    description:
      'Switch off an invite link so that nobody can join with it any more, for example after it reached the wrong person. It cannot be restored; invite_create makes a new one. Any member may revoke any link. People who already joined stay members (see member_update). Nobody is notified.',
    route: 'DELETE /invites/{id}',
    confirm: () => 'Revoke this invite link? Nobody can join with it any more.',
    input: z.strictObject({
      id: uuid.describe('Id of the invite link, from invite_list or invite_create.'),
    }),
  }),
  defineTool({
    name: 'invite_email',
    title: 'Email an invite link',
    description:
      'Email one person an invitation with a new invite link, naming you, the flat and its members; use invite_create if the user wants to send the link themselves. One mail per address and day: a repeat returns duplicate and sends nothing. unconfirmed means it may still arrive, so do not resend. At 20 active links, free one with invite_revoke.',
    route: 'POST /invitations',
    openWorld: true,
    confirm: ({ email }) => `Send an invitation email to ${email}?`,
    input: z.strictObject({
      email: z.email().max(254).describe('Address of the person to invite, as given by the user.'),
    }),
  }),
  defineTool({
    name: 'notification_settings_get',
    title: 'Get notification settings',
    description:
      "Read your own notification settings in this flat, including quiet hours and whether the server can send push at all. Use it before notification_settings_update to see the current values. Other members' settings cannot be read.",
    route: 'GET /notifications',
    input: z.strictObject({}),
  }),
  defineTool({
    name: 'notification_settings_update',
    title: 'Change notification settings',
    description:
      'Change your own notification settings in this flat; send only what changes, after notification_settings_get. Quiet hours apply when start and end are both set and differ, may run past midnight, and drop push except for due chores and imminent events. A new device can only be subscribed in the app. Nobody is notified.',
    route: 'PATCH /notifications',
    idempotent: true,
    input: notifyFlags,
  }),
];
