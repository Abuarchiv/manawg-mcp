/**
 * Optional error reports to Sentry, sent with `fetch` and without an SDK. Without
 * `MANAWG_SENTRY_DSN` nothing is sent. A report carries codes, names and stack frames only: never a
 * message, an argument, an address, a flat code or anything about the user.
 */

import { randomUUID } from 'node:crypto';
import { serverVersion } from '../version.js';
import { describeError, describeFailure, ManaWgError } from './errors.js';

/** An outage fails every call with the same code; one report per kind in this time is enough. */
const REPEAT_MS = 10 * 60_000;
const SEND_TIMEOUT_MS = 5_000;

type Frame = { function: string; filename: string; lineno: number; colno: number };

let endpoint: string | undefined;
let mode: Record<string, string> = {};
const lastSent = new Map<string, number>();

/** Where a DSN takes envelopes; `undefined` for anything that is no DSN. */
export function envelopeUrl(dsn: string): string | undefined {
  if (!URL.canParse(dsn)) return undefined;
  const { protocol, username, host, pathname } = new URL(dsn);
  const [, prefix, project] = /^((?:\/[^/]+)*)\/(\d+)\/?$/.exec(pathname) ?? [];
  if (!/^https?:$/.test(protocol) || !username || prefix === undefined) return undefined;
  return `${protocol}//${host}${prefix}/api/${project}/envelope/?sentry_version=7&sentry_key=${username}`;
}

/** Called once per server; `tags` say how it runs (transport, sign-in mode). */
export function configureReports(dsn: string | undefined, tags: Record<string, string>): void {
  endpoint = dsn === undefined ? undefined : envelopeUrl(dsn);
  mode = tags;
  lastSent.clear();
}

/** Whether a failure is a fault of this server or the app, not a wrong input or a missing right. */
function isFault(error: unknown): boolean {
  if (!(error instanceof ManaWgError)) return true;
  // Status 0: the app gave no answer. The codes the server refuses with never get here.
  return error.status === 0 || error.status >= 500 || error.code === 'invalid_response';
}

/** The first system code in the chain of causes, for example `ECONNREFUSED`. */
function systemCode(error: unknown): string | undefined {
  let current = error;
  for (let depth = 0; depth < 5 && current instanceof Error; depth++) {
    const { code } = current as { code?: unknown };
    if (typeof code === 'string' && /^[A-Z][A-Z0-9_]{2,40}$/.test(code)) return code;
    current = current.cause;
  }
  return undefined;
}

/** Frames of a V8 stack, oldest first. Paths start inside the package, never at the machine's root. */
function stackFrames({ stack = '', message }: Error): Frame[] {
  const frames: Frame[] = [];
  // The stack starts with the message, whose lines may look like frames.
  for (const line of stack.replace(message, () => '').split('\n')) {
    const match = /^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?$/.exec(line);
    if (!match) continue;
    const [, name = '?', path = '', lineno, colno] = match;
    const inside =
      /^.*\/(node_modules\/.+)$/.exec(path)?.[1] ?? /^.*\/((?:dist|src)\/.+)$/.exec(path)?.[1];
    frames.push({
      function: /^[\w$.<>[\] ]{1,100}$/.test(name) ? name : '?',
      filename: inside ?? (/^node:[\w/]+$/.test(path) ? path : '[other]'),
      lineno: Number(lineno),
      colno: Number(colno),
    });
  }
  return frames.reverse();
}

/**
 * A Vercel Function may stop once it has answered. This is the hook `waitUntil` of
 * `@vercel/functions` calls; everywhere else it does not exist and the process runs on anyway.
 */
function keepAlive(work: Promise<unknown>): void {
  type Context = { get?: () => { waitUntil?: (work: Promise<unknown>) => void } | undefined };
  const scope = globalThis as { [key: symbol]: Context | undefined };
  scope[Symbol.for('@vercel/request-context')]?.get?.()?.waitUntil?.(work);
}

function send(source: string, error: unknown): void {
  if (!endpoint || !isFault(error)) return;
  const known = error instanceof ManaWgError ? error : undefined;
  const type = error instanceof Error && /^\w{1,60}$/.test(error.name) ? error.name : 'Error';
  const frames = error instanceof Error ? stackFrames(error) : [];
  const top = frames.at(-1);
  // Which tool hit an outage says nothing about its reason, so known codes group without it. An answer
  // of the wrong shape is a fault of its own per tool.
  const kind = known
    ? [known.code, String(known.status), ...(known.code === 'invalid_response' ? [source] : [])]
    : [type, `${top?.filename}:${top?.lineno}:${top?.colno}`];
  const now = Date.now();
  if (now - (lastSent.get(kind.join()) ?? Number.NEGATIVE_INFINITY) < REPEAT_MS) return;
  lastSent.set(kind.join(), now);

  const cause = systemCode(error);
  const eventId = randomUUID().replaceAll('-', '');
  const timestamp = new Date(now).toISOString();
  // Without `infer_ip`, Sentry would store the address of the server with the event.
  const sdk = {
    name: 'manawg.mcp',
    version: serverVersion(),
    settings: { infer_ip: 'never' },
  };
  const event = {
    event_id: eventId,
    timestamp,
    platform: 'node',
    level: 'error',
    release: `manawg-mcp@${serverVersion()}`,
    environment: 'production',
    ...(known ? { fingerprint: ['manawg-mcp', ...kind] } : {}),
    tags: {
      surface: 'mcp',
      ...mode,
      source,
      ...(known ? { code: known.code, status: String(known.status) } : {}),
      ...(cause ? { cause } : {}),
    },
    exception: {
      values: [{ type, value: known?.code ?? '[redacted]', stacktrace: { frames } }],
    },
    sdk,
  };
  const sent = fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/x-sentry-envelope' },
    body: [{ event_id: eventId, sent_at: timestamp, sdk }, { type: 'event' }, event]
      .map((item) => JSON.stringify(item))
      .join('\n'),
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
  }).catch(() => console.error('error_report_not_sent'));
  keepAlive(sent);
}

/**
 * Logs the cause server-side, reports a fault and returns the text the model is allowed to see.
 * `source` is the name of a tool or resource. A call the client cancelled is no fault.
 */
export function reportFailure(source: string, error: unknown, signal?: AbortSignal): string {
  console.error(describeFailure(source, error));
  if (!signal?.aborted) send(source, error);
  return describeError(error);
}
