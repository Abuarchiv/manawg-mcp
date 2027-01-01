import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ManaWgClient } from '../src/app/client.js';
import { ManaWgError } from '../src/app/errors.js';
import { configureReports, envelopeUrl, reportFailure } from '../src/app/reporting.js';
import { buildServer } from '../src/server/build.js';
import { connectClient } from './helpers/app.js';

const DSN = 'https://abc@o1.ingest.example.test/42';
const send = vi.fn<typeof fetch>();

beforeEach(() => {
  send.mockReset().mockImplementation(async () => new Response());
  vi.stubGlobal('fetch', send);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  configureReports(DSN, { transport: 'http', auth: 'oauth' });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const body = () => String(send.mock.calls[0]?.[1]?.body);
const event = () => JSON.parse(body().split('\n')[2] ?? '');

it('reads the address of a DSN and refuses anything else', () => {
  expect(envelopeUrl(DSN)).toBe(
    'https://o1.ingest.example.test/api/42/envelope/?sentry_version=7&sentry_key=abc',
  );
  expect(envelopeUrl('https://key@sentry.example.test:9000/base/7')).toBe(
    'https://sentry.example.test:9000/base/api/7/envelope/?sentry_version=7&sentry_key=key',
  );
  for (const wrong of [
    '',
    'abc',
    'https://host.test/1',
    'ftp://a@host.test/1',
    'https://a@h.test/x',
  ])
    expect(envelopeUrl(wrong)).toBeUndefined();
});

it('sends nothing without a DSN', () => {
  configureReports(undefined, {});
  reportFailure('chore_list', new TypeError('boom'));
  expect(send).not.toHaveBeenCalled();
});

it('reports an outage by code and system code, without the address in the cause', () => {
  const refused = Object.assign(new Error('connect ECONNREFUSED 10.0.0.1:443'), {
    code: 'ECONNREFUSED',
  });
  const cause = new TypeError('fetch failed', { cause: refused });
  reportFailure('chore_list', new ManaWgError('upstream_unreachable', 0, { cause }));

  expect(event().tags).toEqual({
    surface: 'mcp',
    transport: 'http',
    auth: 'oauth',
    source: 'chore_list',
    code: 'upstream_unreachable',
    status: '0',
    cause: 'ECONNREFUSED',
  });
  expect(event().fingerprint).toEqual(['manawg-mcp', 'upstream_unreachable', '0']);
  expect(body()).not.toContain('10.0.0.1');
  expect(event().sdk.settings.infer_ip).toBe('never');
});

it('keeps the message and the path of the machine out of an unexpected error', () => {
  const error = new TypeError('Anna owes K7Q2M9XD\n    at secret (/home/anna/src/x.ts:1:2)');
  reportFailure('chore_list', error);

  const [exception] = event().exception.values;
  expect(exception).toMatchObject({ type: 'TypeError', value: '[redacted]' });
  expect(exception.stacktrace.frames.length).toBeGreaterThan(0);
  expect(body()).not.toMatch(/Anna|anna|K7Q2M9XD|secret/);
  expect(body()).not.toContain(process.cwd());
});

it('names the package of a frame, and no folder above it', () => {
  const error = new Error('x');
  error.stack = [
    'Error: x',
    '    at decode (file:///home/anna/src/mcp/dist/app/client.js:9:1)',
    '    at file:///home/anna/mcp/node_modules/.pnpm/sdk@2/node_modules/sdk/dist/index.mjs:7:2',
    '    at run (/home/anna/other.js:1:1)',
  ].join('\n');
  reportFailure('chore_list', error);
  const { frames } = event().exception.values[0].stacktrace;
  expect(frames.map((frame: { filename: string }) => frame.filename)).toEqual([
    '[other]',
    'node_modules/sdk/dist/index.mjs',
    'dist/app/client.js',
  ]);
});

it('leaves out wrong inputs, missing rights and cancelled calls', () => {
  reportFailure('chore_list', new ManaWgError('chore_not_found', 404));
  reportFailure('chore_list', new ManaWgError('auth_failed', 401));
  reportFailure('chore_list', new ManaWgError('too_many_requests', 429));
  reportFailure('chore_list', new ManaWgError('timeout', 0), AbortSignal.abort());
  expect(send).not.toHaveBeenCalled();
});

it('reports an answer of the app that has the wrong shape', async () => {
  const app = { call: async () => ({ wgs: 'nope' }) } as unknown as ManaWgClient;
  const client = await connectClient(buildServer(app, {}), 'reports');
  const result = await client.callTool({ name: 'flat_list', arguments: {} });

  expect(result.isError).toBe(true);
  expect(event().tags).toMatchObject({ source: 'flat_list', code: 'invalid_response' });
});

it('reports each kind of fault once in ten minutes, whichever tool hits it', () => {
  vi.useFakeTimers();
  const fail = (tool: string, code = 'timeout') => reportFailure(tool, new ManaWgError(code, 0));
  fail('chore_list');
  fail('expense_list');
  expect(send).toHaveBeenCalledTimes(1);
  fail('chore_list', 'upstream_unreachable');
  expect(send).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(10 * 60_000);
  fail('chore_list');
  expect(send).toHaveBeenCalledTimes(3);
});

it('keeps answers of the wrong shape apart by tool', () => {
  const fail = (tool: string) => reportFailure(tool, new ManaWgError('invalid_response', 200));
  fail('chore_list');
  fail('expense_list');
  fail('chore_list');
  expect(send).toHaveBeenCalledTimes(2);
});

it('answers the model as before when Sentry cannot be reached', async () => {
  send.mockRejectedValue(new Error('offline'));
  expect(reportFailure('chore_list', new ManaWgError('timeout', 0))).toBe(
    'ManaWG request failed: timeout',
  );
  await vi.waitFor(() => expect(console.error).toHaveBeenCalledWith('error_report_not_sent'));
});

it('keeps a Vercel Function alive until the report is out', () => {
  const waitUntil = vi.fn();
  vi.stubGlobal(Symbol.for('@vercel/request-context') as never, { get: () => ({ waitUntil }) });
  reportFailure('chore_list', new ManaWgError('timeout', 0));
  expect(waitUntil).toHaveBeenCalledExactlyOnceWith(expect.any(Promise));
});
