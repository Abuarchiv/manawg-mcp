import type { Client } from '@modelcontextprotocol/client';
import { expect, it, vi } from 'vitest';
import type { WgRequest } from '../src/app/client.js';
import { isSafeCode, ManaWgError } from '../src/app/errors.js';
import { buildServer } from '../src/server/build.js';
import { connectClient, useCleanup } from './helpers/app.js';

// Input rules the app enforces. The MCP must reject these calls itself, before any request, and
// the request shapes below must stay as the app expects them.

const ID = '00000000-0000-4000-8000-000000000002';
const NOW = '2026-11-01T00:00:00Z';

const later = useCleanup();

const send = (client: Client, name: string, args: Record<string, unknown>) =>
  client.callTool({ name, arguments: args });

async function connect({ allowDestructive = true } = {}) {
  const fake = { call: vi.fn().mockResolvedValue({}) };
  // The cancel signal and the replay flag steer the client; the app sees neither.
  const server = buildServer(
    { call: ({ signal: _signal, replay: _replay, ...request }: WgRequest) => fake.call(request) },
    { allowDestructive },
  );
  const client = await connectClient(server, 'contracts');
  later(() => client.close());
  later(() => server.close());
  return { client, fake };
}

const split = { debtorMemberId: ID, amountCents: 1000 };
const share = { debtorMemberId: ID, shares: 1 };
const OTHER = '00000000-0000-4000-8000-000000000003';
const MEMBER_THREE = '00000000-0000-4000-8000-000000000004';

it.each([
  ['flat_create', { name: 'WG', creatorName: 'a'.repeat(81) }],
  [
    'expense_create',
    { amountCents: 1000, description: 'x', splits: [split], recurringExpenseId: ID },
  ],
  [
    'expense_create',
    {
      amountCents: 1000,
      description: 'Rent booked without its payer',
      splits: [split],
      recurringExpenseId: ID,
      expectedRecurringNextDueAt: NOW,
    },
  ],
  ['chat_mark_read', {}],
  ['recurring_advance', { id: ID }],
  ['recurring_advance', { id: ID, expectedNextDueAt: NOW, amountCents: 1 }],
  ['chore_create', { title: 'Bad', recurrenceType: 'weekly' }],
  ['chore_create', { title: 'Bad', intervalMonths: 2 }],
  ['chat_send', { body: 'hi', mentionMemberIds: Array.from({ length: 21 }, () => ID) }],
  ['supply_consume', { id: ID, delta: 0 }],
  ['supply_consume', { id: ID, delta: -1.5 }],
  ['flat_update', {}],
  ['flat_update', { name: 'WG', joiningEnabled: false }],
  ['flat_update', { name: 'a'.repeat(101) }],
  ['chat_send', {}],
  ['chat_send', { body: 'hi', imageUrl: 'https://example.test/a.png' }],
  ['expense_update', { id: ID, currency: 'CHF' }],
  ['supply_add', { name: 'Soap', quantity: 1.005 }],
  ['supply_add', { name: 'Soap', threshold: 10_000 }],
  ['supply_update', { id: ID, quantityDelta: 0.001 }],
  ['supply_update', { id: ID, quantity: 1, expectedQuantity: 1.234, expectedUpdatedAt: NOW }],
  ['notification_settings_update', { notifyStatementEmail: 'yes' }],
  ['flat_export', { sections: ['nonsense'] }],
  ['flat_export', { format: 'csv', sections: ['members'] }],
  ['flat_export', { section: 'members' }],
  ['event_list', { from: NOW }],
  ['event_list', { to: NOW }],
  ['event_create', { title: 'Party', startsAt: '0026-01-01T00:00:00Z' }],
  ['event_create', { title: 'Party', startsAt: '20266-01-01T00:00:00Z' }],
  ['event_occurrence_cancel', { id: ID, occurrenceStartsAt: NOW, expectedUpdatedAt: NOW }],
  ['event_occurrence_update', { id: ID, occurrenceStartsAt: NOW }],
  ['post_update', { id: ID }],
  ['post_update', { id: ID, expectedUpdatedAt: NOW }],
  ['chore_create', { title: 'Bad', intervalDays: 61, recurrenceType: 'months' }],
  ['chore_create', { title: 'Bad', scheduleMode: 'weekly' }],
  ['chore_create', { title: 'Bad', effort: 4 }],
  ['chore_create', { title: 'Bad', effort: 0 }],
  ['chore_create', { title: 'Bad', notes: 'x'.repeat(301) }],
  ['chore_update', { id: ID, effort: 1.5 }],
  ['chore_skip', { id: ID }],
  ['chore_skip', { id: ID, expectedNextDueAt: NOW }],
  ['notification_settings_update', { notifyChatLevel: 'some' }],
  ['notification_settings_update', { choreReminderLeadDays: 2 }],
  ['expense_create', { amountCents: 1000, description: 'x' }],
  [
    'expense_create',
    { amountCents: 1000, description: 'x', splits: [split], splitShares: [share] },
  ],
  [
    'expense_create',
    { amountCents: 1000, description: 'x', splitShares: [{ ...share, shares: 10 }] },
  ],
  [
    'expense_create',
    { amountCents: 1000, description: 'x', splitShares: [{ ...share, shares: 0 }] },
  ],
  ['expense_update', { id: ID, splitShares: [share] }],
  ['expense_update', { id: ID, amountCents: 1000, splits: [split], splitShares: [share] }],
  ['recurring_update', { id: ID, splitShares: [share] }],
  ['recurring_update', { id: ID, amountCents: 1000, splits: [split], splitShares: [share] }],
  [
    'recurring_create',
    {
      description: 'Rent',
      amountCents: 90_000,
      paidByMemberId: ID,
      nextDueAt: NOW,
      splits: [split],
      splitShares: [share],
    },
  ],
  ['recurring_update', { id: ID, currency: 'CHF' }],
  [
    'recurring_create',
    {
      description: 'Rent',
      amountCents: 90_000,
      paidByMemberId: ID,
      nextDueAt: NOW,
      splits: [split],
      currency: 'XXX',
    },
  ],
  ['expense_create', { amountCents: 1_000_000_001, description: 'x', splits: [split] }],
  ['settlement_preview', { fromMemberId: ID, toMemberId: OTHER, currency: 'eur' }],
  ['chat_list', { before: NOW }],
  ['activity_list', { limit: 79 }],
  ['activity_list', { limit: 321 }],
  ['import_preview', { source: 'bogus_csv', payload: 'x' }],
  ['shopping_update', { id: ID }],
  ['supply_update', { id: ID }],
  ['supply_update', { id: ID, wgCode: 'K7Q2M9XD' }],
  ['supply_update', { id: ID, quantity: 1, expectedQuantity: 2 }],
  ['supply_update', { id: ID, quantity: 1, expectedUpdatedAt: NOW }],
  [
    'supply_update',
    { id: ID, quantity: 1, quantityDelta: 2, expectedQuantity: 1, expectedUpdatedAt: NOW },
  ],
  ['recurring_update', { id: ID }],
  ['recurring_update', { id: ID, expectedNextDueAt: NOW, wgCode: 'K7Q2M9XD' }],
  ['absence_update', { id: 'x', startDate: NOW, endDate: NOW, reason: null }],
  ['absence_update', { id: ID, startDate: NOW, reason: null }],
  ['absence_update', { id: ID, startDate: '2026-11-01', endDate: NOW, reason: null }],
  ['absence_update', { id: ID, startDate: '0026-11-01T00:00:00Z', endDate: NOW, reason: null }],
  ['absence_update', { id: ID, startDate: NOW, endDate: NOW, reason: 'x'.repeat(121) }],
  ['absence_update', { id: ID, memberId: ID, startDate: NOW, endDate: NOW, reason: null }],
  // The app clears a reason it is not sent, so leaving it out must not pass silently.
  ['absence_update', { id: ID, startDate: NOW, endDate: NOW }],
])('refuses %s locally when the app would reject %j', async (name, args) => {
  const { client, fake } = await connect();

  const result = await client.callTool({ name, arguments: args });

  expect(result.isError).toBe(true);
  expect(fake.call).not.toHaveBeenCalled();
});

it('sends the export sections as one comma-separated query value', async () => {
  const { client, fake } = await connect();

  await send(client, 'flat_export', { sections: ['choreCompletions', 'inventory'] });

  expect(fake.call).toHaveBeenLastCalledWith({
    method: 'GET',
    path: ['export'],
    query: { format: 'json', sections: 'choreCompletions,inventory' },
  });
});

it('sends null to clear optional event fields', async () => {
  const { client, fake } = await connect();

  await send(client, 'event_update', { id: ID, endsAt: null, location: null });

  expect(fake.call).toHaveBeenLastCalledWith({
    method: 'PATCH',
    path: ['events', ID],
    body: { endsAt: null, location: null },
  });
});

it('replaces the days and the reason of an absence', async () => {
  const { client, fake } = await connect();
  const days = { startDate: '2026-12-20T00:00:00+01:00', endDate: '2026-12-29T23:59:59+01:00' };

  await send(client, 'absence_update', { id: ID, ...days, reason: ' Holiday ' });
  expect(fake.call).toHaveBeenLastCalledWith({
    method: 'PATCH',
    path: ['absences', ID],
    body: { ...days, reason: 'Holiday' },
  });

  await send(client, 'absence_update', { id: ID, ...days, reason: null });
  expect(fake.call).toHaveBeenLastCalledWith({
    method: 'PATCH',
    path: ['absences', ID],
    body: { ...days, reason: null },
  });
});

it.each([
  ['not_owner', 403],
  ['absence_overlaps_existing', 409],
  ['date_range_invalid', 400],
  ['absence_not_found', 404],
])('passes the refusal %s of an absence change on', async (code, status) => {
  const { client, fake } = await connect();
  fake.call.mockRejectedValueOnce(new ManaWgError(code, status));

  const result = await send(client, 'absence_update', {
    id: ID,
    startDate: NOW,
    endDate: NOW,
    reason: null,
  });

  expect(isSafeCode(code)).toBe(true);
  expect(result.isError).toBe(true);
  expect(JSON.stringify(result.content)).toContain(`ManaWG request failed: ${code}`);
});

it('tells the app which occurrence change a tool means', async () => {
  const { client, fake } = await connect();

  await send(client, 'event_occurrence_cancel', { id: ID, occurrenceStartsAt: NOW });
  expect(fake.call).toHaveBeenLastCalledWith({
    method: 'POST',
    path: ['events', ID, 'occurrence'],
    body: { action: 'cancel', occurrenceStartsAt: NOW },
  });

  await send(client, 'event_occurrence_update', {
    id: ID,
    occurrenceStartsAt: NOW,
    title: 'Moved',
    startsAt: NOW,
  });
  expect(fake.call).toHaveBeenLastCalledWith({
    method: 'POST',
    path: ['events', ID, 'occurrence'],
    body: { action: 'detach', occurrenceStartsAt: NOW, title: 'Moved', startsAt: NOW },
  });
});

it('posts a swap request when post_create names a chore', async () => {
  const { client, fake } = await connect();

  await send(client, 'post_create', { content: 'Can someone take it?', choreId: ID });
  expect(fake.call).toHaveBeenLastCalledWith({
    method: 'POST',
    path: ['announcements'],
    body: { content: 'Can someone take it?', kind: 'request', choreId: ID, source: 'chore_swap' },
  });

  await send(client, 'post_create', { content: 'Party on Friday' });
  expect(fake.call).toHaveBeenLastCalledWith({
    method: 'POST',
    path: ['announcements'],
    body: { content: 'Party on Friday', kind: 'info' },
  });
});

it('links an expense to the recurring expense it books', async () => {
  const { client, fake } = await connect();

  await send(client, 'expense_create', {
    amountCents: 1000,
    description: 'Miete',
    splits: [split],
    paidByMemberId: OTHER,
    recurringExpenseId: ID,
    expectedRecurringNextDueAt: NOW,
  });

  expect(fake.call).toHaveBeenLastCalledWith(
    expect.objectContaining({
      body: expect.objectContaining({ recurringExpenseId: ID, expectedRecurringNextDueAt: NOW }),
    }),
  );
});

it('sends the recurrence of a monthly chore', async () => {
  const { client, fake } = await connect();

  await send(client, 'chore_create', {
    title: 'Bad putzen',
    intervalDays: 1,
    recurrenceType: 'months',
  });

  expect(fake.call).toHaveBeenLastCalledWith(
    expect.objectContaining({
      body: expect.objectContaining({ recurrenceType: 'months', intervalDays: 1 }),
    }),
  );
});

it('sends only the name the app accepts for flat_update', async () => {
  const { client, fake } = await connect();

  await send(client, 'flat_update', { name: '  Sonnen-WG ' });

  expect(fake.call).toHaveBeenLastCalledWith({
    method: 'PATCH',
    path: [],
    body: { name: 'Sonnen-WG' },
  });
});

it('trims the chat_send body and forwards replyToMessageId', async () => {
  const { client, fake } = await connect();

  await send(client, 'chat_send', { body: ' hi ', replyToMessageId: ID });

  expect(fake.call).toHaveBeenLastCalledWith({
    method: 'POST',
    path: ['chat', 'messages'],
    body: { body: 'hi', replyToMessageId: ID },
  });
});

it('accepts two-decimal inventory quantities like the app', async () => {
  const { client, fake } = await connect();

  await send(client, 'supply_add', { name: 'Milk', quantity: 1.25, threshold: 0.5 });
  expect(fake.call).toHaveBeenLastCalledWith(
    expect.objectContaining({
      body: expect.objectContaining({ quantity: 1.25, threshold: 0.5 }),
    }),
  );

  await send(client, 'supply_update', {
    id: ID,
    quantity: 2.5,
    expectedQuantity: 1.25,
    expectedUpdatedAt: NOW,
  });
  expect(fake.call).toHaveBeenLastCalledWith(
    expect.objectContaining({
      body: {
        quantity: 2.5,
        expectedQuantity: 1.25,
        expectedUpdatedAt: NOW,
      },
    }),
  );
});

it('sends the notification flags it is given', async () => {
  const { client, fake } = await connect();

  await send(client, 'notification_settings_update', { notifyStatementEmail: false });

  expect(fake.call).toHaveBeenLastCalledWith({
    method: 'PATCH',
    path: ['notifications'],
    body: { notifyStatementEmail: false },
  });
});

it('widens bare event_list dates to hold the day in every time zone', async () => {
  const { client, fake } = await connect();

  await client.callTool({
    name: 'event_list',
    arguments: { from: '2026-11-01', to: '2026-11-30' },
  });
  expect(fake.call).toHaveBeenLastCalledWith({
    method: 'GET',
    path: ['events'],
    query: { from: '2026-10-31T10:00:00.000Z', to: '2026-12-01T11:59:59.999Z' },
  });

  await client.callTool({
    name: 'event_list',
    arguments: { from: '2026-11-01T00:00:00Z', to: '2026-11-30T12:00:00+01:00' },
  });
  expect(fake.call).toHaveBeenLastCalledWith({
    method: 'GET',
    path: ['events'],
    query: { from: '2026-11-01T00:00:00Z', to: '2026-11-30T12:00:00+01:00' },
  });
});

it('asks for current and upcoming events when event_list names no window', async () => {
  const { client, fake } = await connect();

  await send(client, 'event_list', {});

  const { from, to } = fake.call.mock.calls[0]?.[0]?.query ?? {};
  const age = Date.now() - Date.parse(from);
  expect(age).toBeGreaterThanOrEqual(36 * 3_600_000);
  expect(age).toBeLessThan(2 * 86_400_000);
  expect(to).toBe('2200-12-31T23:59:59.999Z');
});

it('forwards the offset flag of preview splits to settlement_commit', async () => {
  const { client, fake } = await connect();
  const other = '00000000-0000-4000-8000-000000000003';

  await client.callTool({
    name: 'settlement_commit',
    arguments: {
      fromMemberId: ID,
      toMemberId: other,
      currency: 'EUR',
      expected: {
        netCents: 700,
        settleableCents: 700,
        remainingCents: 0,
        splits: [
          { id: ID, expenseId: 'e', amountCents: 1000 },
          { id: other, expenseId: 'f', amountCents: 300, offset: true },
        ],
      },
    },
  });

  expect(fake.call).toHaveBeenLastCalledWith({
    method: 'POST',
    path: ['expenses', 'settle-batch'],
    body: {
      fromMemberId: ID,
      toMemberId: other,
      currency: 'EUR',
      expected: {
        currency: 'EUR',
        netCents: 700,
        settleableCents: 700,
        splits: [
          { id: ID, amountCents: 1000 },
          { id: other, amountCents: 300, offset: true },
        ],
      },
    },
  });
});

it('pages chat_list with beforeId and limit', async () => {
  const { client, fake } = await connect();

  await send(client, 'chat_list', { beforeId: ID, limit: 20 });

  expect(fake.call).toHaveBeenLastCalledWith({
    method: 'GET',
    path: ['chat', 'messages'],
    query: { beforeId: ID, limit: 20 },
  });
});

it('passes the activity_list limit through', async () => {
  const { client, fake } = await connect();

  await send(client, 'activity_list', { limit: 200 });

  expect(fake.call).toHaveBeenLastCalledWith({
    method: 'GET',
    path: ['activity'],
    query: { limit: 200 },
  });
});

it('sends the optimistic-lock guard of chore_update', async () => {
  const { client, fake } = await connect();

  await send(client, 'chore_update', { id: ID, title: 'Bins', expectedUpdatedAt: NOW });

  expect(fake.call).toHaveBeenLastCalledWith({
    method: 'PATCH',
    path: ['chores', ID],
    body: { title: 'Bins', expectedUpdatedAt: NOW },
  });
});

it.each(['tricount_csv', 'settleup_csv'])('previews an import from %s', async (source) => {
  const { client, fake } = await connect();

  await send(client, 'import_preview', { source, payload: 'x' });

  expect(fake.call).toHaveBeenLastCalledWith({
    method: 'POST',
    path: ['imports', 'preview'],
    body: { source, payload: 'x' },
  });
});

it('accepts a day interval above the months limit', async () => {
  const { client, fake } = await connect();

  await send(client, 'chore_create', { title: 'Bins', intervalDays: 61, recurrenceType: 'days' });

  expect(fake.call).toHaveBeenCalledTimes(1);
});

it('keeps the id of fixed-cost, supply and shopping calls where the app reads it', async () => {
  const { client, fake } = await connect();

  // The collection route of recurring-expenses takes the id in the body, not in the path.
  await send(client, 'recurring_advance', { id: ID, expectedNextDueAt: NOW });
  expect(fake.call).toHaveBeenLastCalledWith({
    method: 'PATCH',
    path: ['recurring-expenses'],
    body: { id: ID, expectedNextDueAt: NOW },
  });

  await send(client, 'recurring_delete', { id: ID });
  expect(fake.call).toHaveBeenLastCalledWith({
    method: 'DELETE',
    path: ['recurring-expenses'],
    body: { id: ID },
  });

  await send(client, 'recurring_update', { id: ID, paused: true, expectedNextDueAt: NOW });
  expect(fake.call).toHaveBeenLastCalledWith({
    method: 'PATCH',
    path: ['recurring-expenses', ID],
    body: { paused: true, expectedNextDueAt: NOW },
  });

  await send(client, 'supply_consume', { id: ID, delta: -2 });
  expect(fake.call).toHaveBeenLastCalledWith({
    method: 'POST',
    path: ['inventory', ID, 'consume'],
    body: { delta: -2 },
  });

  await send(client, 'supply_update', { id: ID, quantityDelta: 3 });
  expect(fake.call).toHaveBeenLastCalledWith({
    method: 'PATCH',
    path: ['inventory', ID],
    body: { quantityDelta: 3 },
  });

  await send(client, 'shopping_update', {
    id: ID,
    bought: true,
    expectedUpdatedAt: NOW,
    expectedBoughtAt: null,
  });
  expect(fake.call).toHaveBeenLastCalledWith({
    method: 'PATCH',
    path: ['shopping', ID],
    body: { bought: true, expectedUpdatedAt: NOW, expectedBoughtAt: null },
  });

  await send(client, 'shopping_update', {
    id: ID,
    quantity: null,
    expectedUpdatedAt: NOW,
    expectedBoughtAt: null,
  });
  expect(fake.call).toHaveBeenLastCalledWith({
    method: 'PATCH',
    path: ['shopping', ID],
    body: { quantity: null, expectedUpdatedAt: NOW, expectedBoughtAt: null },
  });
});

it('pages expense_list over the full list the app returns', async () => {
  const { client, fake } = await connect();
  const expenses = Array.from({ length: 5 }, (_, index) => ({ id: `e${index}` }));
  fake.call.mockResolvedValueOnce({ expenses, payments: [] });

  const result = await send(client, 'expense_list', { limit: 2, offset: 1 });

  expect(result.structuredContent).toEqual({
    expenses: expenses.slice(1, 3),
    payments: [],
    total: 5,
    hasMore: true,
    nextOffset: 3,
  });
});

it('sends the schedule mode, notes and effort of a chore', async () => {
  const { client, fake } = await connect();

  await send(client, 'chore_create', {
    title: 'Bad',
    scheduleMode: 'fixed',
    notes: '  Boden und Waschbecken  ',
    effort: 3,
  });
  expect(fake.call).toHaveBeenLastCalledWith({
    method: 'POST',
    path: ['chores'],
    body: { title: 'Bad', scheduleMode: 'fixed', notes: 'Boden und Waschbecken', effort: 3 },
  });

  await send(client, 'chore_update', { id: ID, scheduleMode: 'floating', notes: null, effort: 1 });
  expect(fake.call).toHaveBeenLastCalledWith({
    method: 'PATCH',
    path: ['chores', ID],
    body: { scheduleMode: 'floating', notes: null, effort: 1 },
  });
});

it('skips a chore round with the expected occurrence in the body', async () => {
  const { client, fake } = await connect();

  await send(client, 'chore_skip', {
    id: ID,
    expectedNextDueAt: NOW,
    expectedAssignedMemberId: null,
  });

  expect(fake.call).toHaveBeenLastCalledWith({
    method: 'POST',
    path: ['chores', ID, 'skip'],
    body: { expectedNextDueAt: NOW, expectedAssignedMemberId: null },
  });
});

it('sends the chat level and chore reminder lead of notification_settings_update', async () => {
  const { client, fake } = await connect();

  await send(client, 'notification_settings_update', {
    notifyChatLevel: 'mentions',
    choreReminderLeadDays: 1,
  });

  expect(fake.call).toHaveBeenLastCalledWith({
    method: 'PATCH',
    path: ['notifications'],
    body: { notifyChatLevel: 'mentions', choreReminderLeadDays: 1 },
  });
});

// The app applies the flat's currency, so a default here would book yen or francs as euros.
it.each([
  ['expense_create', { amountCents: 1000, description: 'x', splits: [split] }],
  ['settlement_preview', { fromMemberId: ID, toMemberId: OTHER }],
  ['payment_record', { fromMemberId: ID, toMemberId: OTHER, expectedNetCents: 1000 }],
  ['reminder_send', { debtorMemberId: ID, creditorMemberId: OTHER, channel: 'push' }],
  [
    'recurring_create',
    { description: 'Rent', amountCents: 9, paidByMemberId: ID, nextDueAt: NOW, splits: [split] },
  ],
  ['flat_create', { name: 'WG', creatorName: 'Ada' }],
])('%s names no currency unless the assistant does', async (name, args) => {
  const { client, fake } = await connect();

  await send(client, name, args);
  expect(JSON.stringify(fake.call.mock.lastCall)).not.toContain('currency');

  await send(client, name, { ...args, currency: 'JPY' });
  expect(JSON.stringify(fake.call.mock.lastCall)).toContain('JPY');
});

it('turns splitShares of an expense into cents, without the weights', async () => {
  const { client, fake } = await connect();
  const splitShares = [
    { debtorMemberId: ID, shares: 2 },
    { debtorMemberId: OTHER, shares: 1 },
  ];

  await send(client, 'expense_create', { amountCents: 1000, description: 'Rent', splitShares });
  expect(fake.call).toHaveBeenLastCalledWith({
    method: 'POST',
    path: ['expenses'],
    body: {
      amountCents: 1000,
      description: 'Rent',
      category: 'other',
      splits: [
        { debtorMemberId: ID, amountCents: 667 },
        { debtorMemberId: OTHER, amountCents: 333 },
      ],
    },
  });

  await send(client, 'expense_update', { id: ID, amountCents: 100, splitShares });
  expect(fake.call).toHaveBeenLastCalledWith({
    method: 'PATCH',
    path: ['expenses', ID],
    body: {
      amountCents: 100,
      splits: [
        { debtorMemberId: ID, amountCents: 67 },
        { debtorMemberId: OTHER, amountCents: 33 },
      ],
    },
  });
});

it('turns splitShares of a fixed cost into cents and keeps the weights', async () => {
  const { client, fake } = await connect();
  const splitShares = [
    { debtorMemberId: ID, shares: 3 },
    { debtorMemberId: OTHER, shares: 2 },
    { debtorMemberId: MEMBER_THREE, shares: 2 },
  ];

  await send(client, 'recurring_create', {
    description: 'Rent',
    amountCents: 100_000,
    paidByMemberId: ID,
    nextDueAt: NOW,
    splitShares,
  });
  expect(fake.call).toHaveBeenLastCalledWith({
    method: 'POST',
    path: ['recurring-expenses'],
    body: expect.objectContaining({
      splits: [
        { debtorMemberId: ID, amountCents: 42_857, shares: 3 },
        { debtorMemberId: OTHER, amountCents: 28_572, shares: 2 },
        { debtorMemberId: MEMBER_THREE, amountCents: 28_571, shares: 2 },
      ],
    }),
  });

  await send(client, 'recurring_update', { id: ID, amountCents: 100_000, splitShares });
  const [call] = fake.call.mock.lastCall ?? [];
  expect(call.body.splits).toHaveLength(3);
  expect(call.body.splitShares).toBeUndefined();
});

it('breaks a largest-remainder tie in favour of the earlier member', async () => {
  const { client, fake } = await connect();
  await send(client, 'recurring_create', {
    description: 'Internet',
    amountCents: 100,
    paidByMemberId: ID,
    nextDueAt: NOW,
    splitShares: [
      { debtorMemberId: ID, shares: 1 },
      { debtorMemberId: OTHER, shares: 1 },
      { debtorMemberId: MEMBER_THREE, shares: 1 },
    ],
  });
  expect(fake.call).toHaveBeenLastCalledWith({
    method: 'POST',
    path: ['recurring-expenses'],
    body: expect.objectContaining({
      splits: [
        { debtorMemberId: ID, amountCents: 34, shares: 1 },
        { debtorMemberId: OTHER, amountCents: 33, shares: 1 },
        { debtorMemberId: MEMBER_THREE, amountCents: 33, shares: 1 },
      ],
    }),
  });
});
