import { expect, it } from 'vitest';
import { capPayload } from '../src/server/results.js';

const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));

it('halves the largest list until the answer, marker included, fits the byte cap', () => {
  const expenses = Array.from({ length: 500 }, (_, i) => ({ id: `e${i}`, note: '🏠'.repeat(20) }));

  const result = capPayload({ expenses, total: 500 }, { maxBytes: 5000 }) as {
    expenses: unknown[];
    _mcp: { fields: unknown[] };
  };

  expect(bytes(result)).toBeLessThanOrEqual(5000);
  expect(result._mcp.fields).toEqual([
    { field: 'expenses', kept: result.expenses.length, omitted: 500 - result.expenses.length },
  ]);
});

it('shortens a CSV export string and a section nested in a JSON export', () => {
  const csv = capPayload(
    { content: 'row\n'.repeat(5000), contentType: 'text/csv' },
    { maxBytes: 1000 },
  );
  expect(csv).toMatchObject({ contentType: 'text/csv', _mcp: { fields: [{ field: 'content' }] } });

  const rows = Array.from({ length: 400 }, (_, i) => ({ id: i, pad: 'x'.repeat(40) }));
  const json = capPayload(
    { sections: { members: [{ id: 1 }], expenses: rows } },
    { maxBytes: 4000 },
  );
  expect(bytes(json)).toBeLessThanOrEqual(4000);
  expect(json).toMatchObject({
    sections: { members: [{ id: 1 }] },
    _mcp: { fields: [{ field: 'sections.expenses' }] },
  });
});

it('keeps the newest end of a chronological list', () => {
  const messages = Array.from({ length: 100 }, (_, i) => ({ id: i, text: 'x'.repeat(50) }));

  const result = capPayload({ messages }, { maxBytes: 2000, keep: 'tail' }) as {
    messages: Array<{ id: number }>;
  };

  expect(result.messages.at(-1)?.id).toBe(99);
});

it('answers with an oversized marker when nothing can be shortened', () => {
  const memberMapping = Object.fromEntries(
    Array.from({ length: 4000 }, (_, i) => [`Person Number ${i} Surname`, null]),
  );

  const result = capPayload({ parsed: [{ a: 1 }], memberMapping }, { maxBytes: 100_000 });

  expect(result).toEqual({
    _mcp: {
      truncated: true,
      oversized: true,
      originalBytes: bytes({ parsed: [{ a: 1 }], memberMapping }),
    },
  });
});

it('drops the internal ids at any depth', () => {
  const result = capPayload({
    wgId: 'w',
    members: [{ id: 'm', name: 'Ada', authUserId: 'u' }],
    imports: { rows: [{ importDuplicateKey: 'k', amountCents: 1 }] },
  });

  expect(result).toEqual({
    members: [{ id: 'm', name: 'Ada' }],
    imports: { rows: [{ amountCents: 1 }] },
  });
});
