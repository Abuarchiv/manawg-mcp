import {
  Client,
  InMemoryTransport,
  StreamableHTTPClientTransport,
} from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { expect, it, vi } from 'vitest';
import { buildServer } from '../src/server/build.js';

// A tool that cannot be undone runs only after the user said yes in the client (MRTR elicitation
// on 2026-07-28, elicitation/create on a 2025 stdio connection). Without a way to ask, it refuses.

const ID = '00000000-0000-4000-8000-000000000002';
type Era = '2026-07-28' | '2025 stdio' | '2025 http';
type Answer = { action: 'accept' | 'decline' | 'cancel'; content?: Record<string, boolean> };

async function deleteExpense(era: Era, answer?: Answer, allowDestructive = false) {
  const app = { call: vi.fn().mockResolvedValue({ deleted: true }) };
  const factory = () => buildServer(app, { allowDestructive });
  const client = new Client(
    { name: 'confirm-test', version: '0.0.0' },
    {
      capabilities: answer ? { elicitation: {} } : {},
      ...(era === '2026-07-28' ? { versionNegotiation: { mode: { pin: era } } } : {}),
    },
  );
  const questions: string[] = [];
  if (answer) {
    client.setRequestHandler('elicitation/create', async (request) => {
      questions.push(request.params.message);
      return answer;
    });
  }
  if (era === '2025 stdio') {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await Promise.all([client.connect(clientSide), factory().connect(serverSide)]);
  } else {
    const handler = createMcpHandler(factory, { legacy: 'stateless' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL('http://localhost/mcp'), {
        fetch: (url, init) => handler.fetch(new Request(url, init)),
      }),
    );
  }
  const result = await client.callTool({ name: 'expense_delete', arguments: { id: ID } });
  await client.close();
  const [content] = result.content as Array<{ text: string }>;
  return { questions, requests: app.call.mock.calls.length, text: content?.text ?? '' };
}

const yes: Answer = { action: 'accept', content: { confirm: true } };

it.each<[Era, Answer | undefined, number, string]>([
  ['2026-07-28', yes, 1, '{"deleted":true}'],
  ['2026-07-28', { action: 'decline' }, 0, 'confirmation_declined'],
  ['2026-07-28', { action: 'accept', content: { confirm: false } }, 0, 'confirmation_declined'],
  ['2026-07-28', undefined, 0, 'confirmation_unavailable'],
  ['2025 stdio', yes, 1, '{"deleted":true}'],
  ['2025 stdio', { action: 'cancel' }, 0, 'confirmation_declined'],
  // Stateless 2025 HTTP cannot send the server a request back: nothing to ask with.
  ['2025 http', yes, 0, 'confirmation_unavailable'],
])('deletes on %s only after a yes (answer %j)', async (era, answer, requests, text) => {
  const outcome = await deleteExpense(era, answer);

  expect(outcome.requests).toBe(requests);
  expect(outcome.text).toContain(text);
  if (era !== '2025 http' && answer) {
    expect(outcome.questions).toEqual([
      'Delete this expense and its shares for the whole flat? This cannot be undone.',
    ]);
  }
});

it('runs without asking when MANAWG_ALLOW_DESTRUCTIVE is set', async () => {
  const outcome = await deleteExpense('2026-07-28', undefined, true);

  expect(outcome).toMatchObject({ questions: [], requests: 1 });
});

it.each([
  [false, 'do not ask a second time'],
  [true, 'get the explicit go-ahead of the user before calling them'],
])('tells the agent who asks the user (MANAWG_ALLOW_DESTRUCTIVE %s)', async (allow, text) => {
  const client = new Client({ name: 'confirm-test', version: '0.0.0' });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const server = buildServer({ call: vi.fn() }, { allowDestructive: allow });
  await Promise.all([client.connect(clientSide), server.connect(serverSide)]);

  expect(client.getInstructions()).toContain(text);
  await client.close();
});
