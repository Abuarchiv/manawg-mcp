import { expect, it } from 'vitest';
import { MEMBER_A, MEMBER_B, SECOND_WG_CODE, useHarness, WG_CODE } from './helpers/app.js';

// Whole-system regression flows: real session controller + HTTP client + MCP server against a
// stateful stub of the ManaWG app (see helpers/app.ts).

const harness = useHarness();

it('keeps one session across tools and resources, and recovers when it is revoked', async () => {
  const h = await harness();

  await h.call('flat_summary');
  await h.client.readResource({ uri: 'manawg://current/summary' });
  expect(h.app.tokenCalls()).toBe(1);

  h.app.revokeSession();
  await h.call('flat_summary');
  expect(h.app.tokenCalls()).toBe(2);
});

it('walks the shopping list: duplicates and stale versions are reported, a re-read fixes them', async () => {
  const h = await harness();

  await h.call('shopping_add', { name: '  Milch ', quantity: '2' });
  expect(await h.callError('shopping_add', { name: 'Milch' })).toContain('shopping_item_duplicate');

  const [item] = (await h.call('shopping_list')).items as Array<{
    id: string;
    updatedAt: string;
    boughtAt: string | null;
  }>;
  const stale = {
    id: item?.id,
    bought: true,
    expectedUpdatedAt: '2020-01-01T00:00:00Z',
    expectedBoughtAt: null,
  };
  expect(await h.callError('shopping_update', stale)).toContain('shopping_item_changed');

  await h.call('shopping_update', {
    id: item?.id,
    bought: true,
    expectedUpdatedAt: item?.updatedAt,
    expectedBoughtAt: item?.boughtAt,
  });
  expect(h.app.state.shopping[0]?.bought).toBe(true);
});

it('completes a chore occurrence once and refuses a replay of the old occurrence', async () => {
  const h = await harness();

  const created = (await h.call('chore_create', {
    title: 'Bad putzen',
    nextDueAt: '2026-11-01T08:00:00.000Z',
    assignedMemberId: MEMBER_A,
  })) as { chore: { id: string; nextDueAt: string } };

  const completion = {
    id: created.chore.id,
    expectedNextDueAt: created.chore.nextDueAt,
    expectedAssignedMemberId: MEMBER_A,
  };
  await h.call('chore_complete', completion);
  expect(await h.callError('chore_complete', completion)).toContain('chore_occurrence_changed');
});

it('books an expense, previews the settlement and commits the preview unchanged', async () => {
  const h = await harness();
  const splits = [{ debtorMemberId: MEMBER_B, amountCents: 1200 }];

  expect(
    await h.callError('expense_create', { amountCents: 1000, description: 'Pizza', splits }),
  ).toContain('splits_sum_mismatch');
  await h.call('expense_create', { amountCents: 1200, description: 'Pizza', splits });

  const preview = await h.call('settlement_preview', {
    fromMemberId: MEMBER_B,
    toMemberId: MEMBER_A,
  });
  expect(preview.settleableCents).toBe(1200);

  // The app rejects unknown keys in `expected`; the preview carries extra ones.
  await h.call('settlement_commit', {
    fromMemberId: MEMBER_B,
    toMemberId: MEMBER_A,
    currency: 'EUR',
    expected: preview,
  });
});

it('commits a mutual-debt settlement with the offset split of the preview', async () => {
  const h = await harness();
  await h.call('expense_create', {
    amountCents: 1000,
    description: 'Pizza',
    splits: [{ debtorMemberId: MEMBER_B, amountCents: 1000 }],
  });
  await h.call('expense_create', {
    amountCents: 300,
    description: 'Bus',
    paidByMemberId: MEMBER_B,
    splits: [{ debtorMemberId: MEMBER_A, amountCents: 300 }],
  });
  h.app.state.offsetSplits.push(String(h.app.state.expenses[1]?.splits[0]?.id));

  const preview = await h.call('settlement_preview', {
    fromMemberId: MEMBER_B,
    toMemberId: MEMBER_A,
  });
  expect(preview.settleableCents).toBe(700);

  await h.call('settlement_commit', {
    fromMemberId: MEMBER_B,
    toMemberId: MEMBER_A,
    currency: 'EUR',
    expected: preview,
  });
});

it('sends an idempotency key on a write and none on a read', async () => {
  const h = await harness();

  await h.call('shopping_list');
  await h.call('shopping_add', { name: 'Brot' });

  const [read, write] = h.app.seen.filter((entry) => entry.path.endsWith('/shopping'));
  expect(read?.idempotencyKey).toBeUndefined();
  expect(write?.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
});

it('adds and removes a chat reaction', async () => {
  const h = await harness();
  const message = '00000000-0000-4000-8000-0000000000c1';

  await h.call('chat_react', { id: message, emoji: '👍' });
  expect(h.app.state.reactions).toEqual(['👍']);
  await h.call('chat_unreact', { id: message, emoji: '👍' });
  expect(h.app.state.reactions).toEqual([]);
});

it('reports long rate limits with retry_after_s instead of sleeping, and never leaks upstream bodies', async () => {
  const h = await harness();

  h.app.failNext(1, 429, { 'retry-after': '120' });
  const message = await h.callError('shopping_list');

  expect(message).toBe('ManaWG request failed: too_many_requests retry_after_s=120');
  expect(message).not.toContain('do-not-leak');
});

it('pages the expense list without skipping a row', async () => {
  const h = await harness();
  h.app.state.expenses = Array.from({ length: 250 }, (_, i) => ({
    id: `e${i}`,
    amountCents: i,
    description: 'x'.repeat(1000),
    splits: [],
  }));

  // A page of 200 such expenses is over the result cap: it ends early and nextOffset resumes there.
  const seen: string[] = [];
  let offset: number | undefined = 0;
  while (offset !== undefined) {
    const page = (await h.call('expense_list', { limit: 200, offset })) as {
      expenses: Array<{ id: string }>;
      nextOffset?: number;
      _mcp?: unknown;
    };
    expect(page._mcp).toBeUndefined();
    seen.push(...page.expenses.map((expense) => expense.id));
    offset = page.nextOffset;
  }
  expect(seen).toEqual(h.app.state.expenses.map((expense) => expense.id));
});

it('returns the CSV export as text', async () => {
  const h = await harness();

  expect(await h.call('flat_export', { format: 'csv', section: 'expenses' })).toEqual({
    contentType: 'text/csv; charset=utf-8',
    content: 'id,description\n1,Pizza\n',
  });
  expect(h.app.seen.at(-1)?.query).toEqual({ format: 'csv', section: 'expenses' });
});

it('reaches account routes without the WG code', async () => {
  const h = await harness();

  const mine = await h.call('flat_list');
  expect(mine.wgs).toHaveLength(1);
  await h.call('flat_create', { name: 'Zweite WG', creatorName: 'Ada' });

  expect(h.app.seen.map((entry) => entry.path)).toEqual(['/api/wg/mine', '/api/wg']);
});

it('works in the only flat of the account without any configured code', async () => {
  const h = await harness({ defaultWgCode: null, credentials: 'bearer' });

  await h.call('shopping_list');
  await h.call('chore_list');

  // One lookup of the account's flats, then straight to the flat.
  expect(h.app.seen.map((entry) => entry.path)).toEqual([
    '/api/wg/mine',
    `/api/wg/${WG_CODE}/shopping`,
    `/api/wg/${WG_CODE}/chores`,
  ]);
});

it('stops guessing the flat once the account created a second one', async () => {
  const h = await harness({ defaultWgCode: null });

  await h.call('shopping_list');
  await h.call('flat_create', { name: 'Zweite WG', creatorName: 'Ada' });

  expect(await h.callError('shopping_list')).toContain('wg_code_required');
});

it('asks for wgCode when the account has several flats, then serves each flat it names', async () => {
  const h = await harness({ defaultWgCode: null, wgs: [WG_CODE, SECOND_WG_CODE] });

  expect(await h.callError('shopping_list')).toBe(
    'ManaWG request failed: wg_code_required (the account belongs to several flats: call flat_list and pass wgCode)',
  );

  await h.call('shopping_list', { wgCode: SECOND_WG_CODE.toLowerCase() });
  await h.call('shopping_add', { wgCode: WG_CODE, name: 'Milch' });

  expect(h.app.seen.slice(-2).map((entry) => [entry.path, entry.body])).toEqual([
    [`/api/wg/${SECOND_WG_CODE}/shopping`, undefined],
    [`/api/wg/${WG_CODE}/shopping`, { name: 'Milch', bought: false }],
  ]);
  expect(await h.callError('shopping_list', { wgCode: 'nope' })).toContain('wgCode');
});

it('requires a choice before writing after joining a second flat outside MCP', async () => {
  const h = await harness({ defaultWgCode: null, credentials: 'bearer' });
  await h.call('shopping_list');
  h.app.state.wgs.push(SECOND_WG_CODE);
  expect(await h.callError('shopping_add', { name: 'Milch' })).toContain('wg_code_required');
  expect(h.app.seen.every((entry) => entry.method === 'GET')).toBe(true);
  await h.call('shopping_add', { name: 'Milch', wgCode: SECOND_WG_CODE });
  expect(h.app.seen.at(-1)?.path).toBe(`/api/wg/${SECOND_WG_CODE}/shopping`);
});

it('stops using a cached flat after flat_list shows a second membership', async () => {
  const h = await harness({ defaultWgCode: null });
  await h.call('shopping_list');
  h.app.state.wgs.push(SECOND_WG_CODE);
  expect((await h.call('flat_list')).wgs).toHaveLength(2);
  expect(await h.callError('shopping_list')).toContain('wg_code_required');
});
