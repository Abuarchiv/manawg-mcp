import { randomUUID } from 'node:crypto';
import type { SessionController } from '../auth/session.js';
import { type AppConfig, SHARE_CODE_PATTERN } from '../config.js';
import { isRecord } from '../server/results.js';
import { isSafeCode, ManaWgError } from './errors.js';

export type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE';

/**
 * `METHOD /path` of an app route, relative to the flat (`/api/wg/<code>`), or to `/api/wg` for
 * account routes, e.g. `PATCH /expenses/{id}`. A tool fills a `{name}` segment from its input.
 */
export type Route = `${HttpMethod} /${string}`;

export type QueryParams = Record<string, string | number | boolean | undefined>;

export type RequestScope = 'wg' | 'account';

export type WgRequest = {
  path: string[];
  method?: HttpMethod;
  query?: QueryParams;
  body?: unknown;
  /** `account` targets the account-level routes under `/api/wg/*` that live outside a WG code. */
  scope?: RequestScope;
  /** Share code of the flat; falls back to the configured default, then to the only flat. */
  wgCode?: string;
  /** Aborts the whole call, retries included, e.g. when the MCP client disconnects. */
  signal?: AbortSignal;
  /** The app replays the first answer of this write to a retry with the same Idempotency-Key. */
  replay?: boolean;
};

export type ManaWgClient = {
  call(request: WgRequest): Promise<unknown>;
};

/** How a request proves who it acts for. */
type Credentials = {
  apply(headers: Headers): Promise<void>;
  /** Takes up credential rotations the app returns (`Set-Cookie`). */
  ingest?(response: Response): Promise<void>;
  /** Drops cached credentials after a 401 so the next `apply` signs in again. */
  invalidate?(): void;
  /** Verified identity of the user these credentials act for; lets per-request clients share lookups. */
  subject?: string;
};

/** The server's own signed-in account, sent as the `@supabase/ssr` session cookie. */
export function sessionCredentials(session: SessionController): Credentials {
  return {
    apply: async (headers) => {
      headers.set('cookie', await session.cookieHeader());
    },
    ingest: (response) => session.ingest(response),
    invalidate: () => session.invalidate(),
  };
}

/**
 * A user's verified OAuth access token, forwarded unchanged. `subject` is the user id from the
 * verified token; pass it only for a token that has been verified.
 */
export function bearerCredentials(token: string, subject?: string): Credentials {
  return {
    apply: async (headers) => {
      headers.set('authorization', `Bearer ${token}`);
    },
    ...(subject ? { subject } : {}),
  };
}

/** 429 plus the transient server failures worth another attempt. */
const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);
const DEFAULT_RETRY_DELAYS_MS = [200, 800];
/** Longer rate limits are surfaced instead of slept out inside a tool call. */
const MAX_AUTO_RETRY_DELAY_MS = 2_000;
/** Everything one tool call may spend, retries and the flat lookup included (hosted limit: 60 s). */
const CALL_DEADLINE_MS = 45_000;

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    timer.unref();
    signal.addEventListener('abort', done, { once: true });
  });
}

/** Waits for `promise`, but gives up with a timeout as soon as this caller's own `signal` aborts. */
function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    // Nobody waits for `promise` any more: an unhandled rejection would end the process.
    promise.catch(() => undefined);
    return Promise.reject(new ManaWgError('timeout', 0));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new ManaWgError('timeout', 0));
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

/** Whether sending the request again after a lost answer cannot apply it twice. */
function repeatable(request: WgRequest): boolean {
  const method = request.method ?? 'GET';
  // Deleting twice leaves the same state; a retry that finds the row gone is answered in `send`.
  return method === 'GET' || method === 'DELETE' || request.replay === true;
}

/** Failures that happen before a single byte of the request left: nothing reached the app. */
const NOT_SENT_CODES = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
]);

function neverSent(error: unknown): boolean {
  const cause = error instanceof Error ? error.cause : undefined;
  return isRecord(cause) && NOT_SENT_CODES.has(String(cause.code));
}

function retryAfterSeconds(response: Response): number | undefined {
  const header = response.headers.get('retry-after');
  if (!header) {
    return undefined;
  }
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.round(seconds);
  }
  const date = Date.parse(header);
  if (Number.isNaN(date)) {
    return undefined;
  }
  return Math.max(0, Math.round((date - Date.now()) / 1000));
}

/** Maps an error response to an allowlisted code, falling back to a status-derived one. */
function safeCode(payload: unknown, status: number): string {
  if (isRecord(payload)) {
    if (payload.code !== undefined) {
      if (isSafeCode(payload.code)) {
        return payload.code;
      }
    } else if (isSafeCode(payload.error)) {
      return payload.error;
    }
  }
  if (status === 401) {
    return 'auth_required';
  }
  if (status === 403) {
    return 'access_denied';
  }
  if (status === 404) {
    return 'not_found';
  }
  if (status === 429) {
    return 'too_many_requests';
  }
  if (status >= 500) {
    return 'internal_error';
  }
  return `upstream_http_${status}`;
}

// Only a missing target confirms the desired state. A proxy 404 or a missing parent does not.
const MISSING_DELETE_TARGET = new Map([
  ['absences/:id', 'absence_not_found'],
  ['announcements/:id', 'announcement_not_found'],
  ['announcements/:id/comments/:id', 'comment_not_found'],
  ['calendar-subscription', 'calendar_subscription_not_found'],
  ['chat/messages/:id', 'message_not_found'],
  ['chores/:id', 'chore_not_found'],
  ['events/:id', 'event_not_found'],
  ['expenses/:id', 'expense_not_found'],
  ['imports/:id', 'import_not_found'],
  ['inventory/:id', 'item_not_found'],
  ['invites/:id', 'invite_not_found'],
  ['payments/manual/:id', 'payment_not_found'],
  ['recurring-expenses', 'recurring_expense_not_found'],
  ['shopping/:id', 'item_not_found'],
]);

function missingDeleteTarget(path: string[], code: string): boolean {
  const pattern = path.map((segment, index) => {
    if (path[0] === 'announcements' && index === 1) return ':id';
    return index > 0 && index === path.length - 1 ? ':id' : segment;
  });
  return MISSING_DELETE_TARGET.get(pattern.join('/')) === code;
}

/** 503 codes the app answers before it writes anything; a proxy's own 503 carries none of them. */
const NOT_WRITTEN_CODES = new Set([
  'busy_retry',
  'migration_read_only',
  'rate_limiter_unavailable',
]);

function uncertainServerError(status: number, code: string): boolean {
  return status >= 500 && !(status === 503 && NOT_WRITTEN_CODES.has(code));
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

/** Reads a successful body: JSON, an empty body as `{}`, or an explicit CSV export. */
async function decodeSuccess(response: Response, request?: WgRequest): Promise<unknown> {
  const contentType = response.headers.get('content-type');
  let text: string;
  try {
    text = await response.text();
  } catch {
    throw new ManaWgError('invalid_response', response.status);
  }
  const mediaType = contentType?.split(';', 1)[0]?.trim().toLowerCase();
  if (
    request?.query?.format === 'csv' &&
    request.query.summary !== 'counts' &&
    request.scope !== 'account' &&
    (request.method ?? 'GET') === 'GET' &&
    request.path.length === 1 &&
    request.path[0] === 'export'
  ) {
    if (mediaType !== 'text/csv') throw new ManaWgError('invalid_response', response.status);
    return { contentType, content: text };
  }
  // An upstream proxy may return an HTML login or maintenance page with status 200.
  if (mediaType && mediaType !== 'application/json' && !mediaType.endsWith('+json')) {
    throw new ManaWgError('invalid_response', response.status);
  }
  if (text === '') {
    return {};
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new ManaWgError('invalid_response', response.status);
  }
}

/** Turns a response into its payload, or throws a sanitized `ManaWgError`. */
async function decode(response: Response, request?: WgRequest): Promise<unknown> {
  if (response.ok) {
    return decodeSuccess(response, request);
  }
  const payload = await response.json().catch(() => undefined);
  const seconds =
    response.status === 429 || response.status === 503 ? retryAfterSeconds(response) : undefined;
  throw new ManaWgError(safeCode(payload, response.status), response.status, {
    retryAfterSeconds: seconds,
  });
}

/** Drops an answer that will not be read, so its connection can be reused. */
async function discard(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => undefined);
}

async function peekJson(response: Response): Promise<unknown> {
  try {
    return await response.clone().json();
  } catch {
    return undefined;
  }
}

/** The account's only flat; joining or creating another one must not keep it valid long. */
const ONLY_WG_TTL_MS = 60_000;
const MAX_SHARED_ONLY_WG = 500;

type OnlyWgEntry = { code: Promise<string>; until: number };

/** Hosted mode builds a client per request; their lookups are shared per verified user. */
const sharedOnlyWg = new Map<string, OnlyWgEntry>();

/** Codes after which a cached "only flat" may be stale (left, deactivated or deleted). */
const MEMBERSHIP_GONE_CODES = new Set(['not_a_member', 'member_deactivated', 'wg_not_found']);

function onlyWgCode(payload: unknown): string {
  if (!isRecord(payload) || !Array.isArray(payload.wgs)) {
    throw new ManaWgError('invalid_response', 200);
  }
  if (payload.wgs.length === 0) throw new ManaWgError('no_wg_membership', 400);
  // Never infer a single membership by filtering incomplete entries out of a longer list.
  if (payload.wgs.length > 1) throw new ManaWgError('wg_code_required', 400);
  const [wg] = payload.wgs;
  if (!isRecord(wg) || typeof wg.code !== 'string' || !SHARE_CODE_PATTERN.test(wg.code)) {
    throw new ManaWgError('invalid_response', 200);
  }
  return wg.code;
}

export function createManaWgClient(
  config: Pick<AppConfig, 'baseUrl' | 'origin' | 'timeoutMs' | 'defaultWgCode'>,
  fetchImpl: typeof fetch = fetch,
  credentials?: Credentials,
  { retryDelaysMs = DEFAULT_RETRY_DELAYS_MS }: { retryDelaysMs?: number[] } = {},
): ManaWgClient {
  /** Per-user cache when shared across clients, per-client otherwise. */
  const onlyWgStore = credentials?.subject ? sharedOnlyWg : new Map<string, OnlyWgEntry>();
  const onlyWgKey = `${config.baseUrl}\n${credentials?.subject ?? ''}`;

  function buildUrl(request: WgRequest, wgCode: string | undefined): string {
    const base = wgCode === undefined ? [] : [wgCode];
    const segments = [...base, ...request.path].map((segment) => encodeURIComponent(segment));
    const url = new URL([config.baseUrl, 'api', 'wg', ...segments].join('/'));
    for (const [name, value] of Object.entries(request.query ?? {})) {
      if (value !== undefined && value !== '') {
        url.searchParams.set(name, String(value));
      }
    }
    return url.href;
  }

  /** Milliseconds to wait before the next attempt, or undefined to give up. */
  function nextDelay(response: Response, fallbackMs: number): number | undefined {
    if (!RETRYABLE_STATUS.has(response.status)) {
      return undefined;
    }
    // A 429 and a 503 `busy_retry` say how long to wait; other 5xx carry no hint.
    const seconds =
      response.status === 429 || response.status === 503 ? retryAfterSeconds(response) : undefined;
    if (seconds === undefined) {
      return fallbackMs;
    }
    return seconds * 1000 <= MAX_AUTO_RETRY_DELAY_MS ? seconds * 1000 : undefined;
  }

  async function perform(
    request: WgRequest,
    wgCode: string | undefined,
    deadline: AbortSignal,
    idempotencyKey?: string,
    retried = false,
  ): Promise<Response> {
    const method = request.method ?? 'GET';
    const headers = new Headers({ accept: 'application/json, text/csv', origin: config.origin });
    if (credentials) {
      try {
        // Sign-in can take several token requests: it counts against the deadline and stops
        // waiting on cancellation. A sign-in left behind still settles and fills the cache.
        await untilAborted(credentials.apply(headers), deadline);
      } catch (error) {
        if (error instanceof ManaWgError) {
          throw error;
        }
        throw new ManaWgError('auth_failed', 401, { cause: error });
      }
    }
    if (request.body !== undefined) {
      headers.set('content-type', 'application/json');
    }
    if (idempotencyKey) {
      headers.set('idempotency-key', idempotencyKey);
    }

    const init: RequestInit = {
      method,
      headers,
      redirect: 'error',
      signal: AbortSignal.any([AbortSignal.timeout(config.timeoutMs), deadline]),
    };
    if (request.body !== undefined) {
      init.body = JSON.stringify(request.body);
    }

    let response: Response;
    try {
      response = await fetchImpl(buildUrl(request, wgCode), init);
    } catch (error) {
      // The message can carry the upstream address: it goes to the log as the cause only.
      if (neverSent(error)) {
        throw new ManaWgError('upstream_unreachable', 0, { cause: error });
      }
      // A TimeoutError is the per-attempt timeout. Either way the request may have arrived.
      const timedOut =
        deadline.aborted || (error instanceof Error && error.name === 'TimeoutError');
      throw new ManaWgError(timedOut ? 'timeout' : 'upstream_network_error', 0, {
        cause: error,
        unconfirmed: method !== 'GET',
      });
    }
    await credentials?.ingest?.(response);

    // The session may have been revoked server-side: sign in again exactly once.
    if (!retried && credentials?.invalidate && response.status === 401) {
      // Only `auth_required` means the session is gone; `not_a_member` and `member_deactivated`
      // also come as 401 but answer for the flat.
      if (safeCode(await peekJson(response), response.status) === 'auth_required') {
        await discard(response);
        credentials.invalidate();
        return perform(request, wgCode, deadline, idempotencyKey, true);
      }
    }
    return response;
  }

  /**
   * One request with bounded retries: a 429 and an unreachable app always (the request never
   * ran), a lost answer or a transient 5xx only when `repeatable`. `state.unconfirmed` records
   * that an attempt may have been applied without us seeing its answer.
   */
  async function send(
    request: WgRequest,
    wgCode: string | undefined,
    deadline: AbortSignal,
    idempotencyKey: string | undefined,
    state: { unconfirmed: boolean },
  ): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      const fallbackMs = retryDelaysMs[attempt];
      let response: Response;
      try {
        response = await perform(request, wgCode, deadline, idempotencyKey);
      } catch (error) {
        if (!(error instanceof ManaWgError) || fallbackMs === undefined || deadline.aborted) {
          throw error;
        }
        const lost = error.code === 'timeout' || error.code === 'upstream_network_error';
        if (error.code !== 'upstream_unreachable' && !(lost && repeatable(request))) {
          throw error;
        }
        state.unconfirmed ||= error.unconfirmed;
        await sleep(fallbackMs, deadline);
        continue;
      }

      if (state.unconfirmed && request.method === 'DELETE' && response.status === 404) {
        // A retry can establish that the target is gone, but not who deleted it.
        const code = safeCode(await peekJson(response), response.status);
        if (missingDeleteTarget(request.path, code)) {
          await discard(response);
          return jsonResponse({ deleted: true, alreadyGone: true });
        }
      }

      const delay = fallbackMs === undefined ? undefined : nextDelay(response, fallbackMs);
      if (delay === undefined || (response.status !== 429 && !repeatable(request))) {
        return response;
      }
      // Only the app's own codes prove that nothing was written. A proxy can also return 503.
      if (!state.unconfirmed && (request.method ?? 'GET') !== 'GET' && response.status >= 500) {
        // Do not wait for an HTML error page to finish before retrying.
        const type = response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
        const code =
          response.status === 503 && (type === 'application/json' || type?.endsWith('+json'))
            ? safeCode(await response.json().catch(() => undefined), 503)
            : '';
        state.unconfirmed = uncertainServerError(response.status, code);
      }
      await discard(response);
      if (delay > 0) {
        await sleep(delay, deadline);
      }
    }
  }

  /** Reads can reuse the account's only flat for up to a minute. */
  function onlyWg(deadline: AbortSignal): Promise<string> {
    const cached = onlyWgStore.get(onlyWgKey);
    if (cached && cached.until > Date.now()) {
      return untilAborted(cached.code, deadline);
    }
    const entry = {
      // Shared between requests, so it must not die with the first caller's deadline or signal.
      code: send(
        { path: ['mine'], scope: 'account' },
        undefined,
        AbortSignal.timeout(CALL_DEADLINE_MS),
        undefined,
        { unconfirmed: false },
      )
        .then(decode)
        .then(onlyWgCode),
      until: Date.now() + ONLY_WG_TTL_MS,
    };
    for (const [key, other] of onlyWgStore) {
      if (other.until <= Date.now()) onlyWgStore.delete(key);
    }
    if (onlyWgStore.size >= MAX_SHARED_ONLY_WG) {
      onlyWgStore.delete(onlyWgStore.keys().next().value as string);
    }
    onlyWgStore.set(onlyWgKey, entry);
    entry.code.catch(() => {
      if (onlyWgStore.get(onlyWgKey) === entry) onlyWgStore.delete(onlyWgKey);
    });
    return untilAborted(entry.code, deadline);
  }

  async function wgCodeFor(request: WgRequest, deadline: AbortSignal): Promise<string | undefined> {
    if (request.scope === 'account') {
      return undefined;
    }
    const explicit = request.wgCode || config.defaultWgCode;
    if (explicit === undefined) {
      // A second membership can appear outside MCP. Never route a write from a cached guess.
      if ((request.method ?? 'GET') !== 'GET') onlyWgStore.delete(onlyWgKey);
      return onlyWg(deadline);
    }
    if (!SHARE_CODE_PATTERN.test(explicit)) {
      throw new ManaWgError('invalid_share_code', 400);
    }
    return explicit;
  }

  return {
    async call(request: WgRequest): Promise<unknown> {
      const deadline = AbortSignal.any([
        AbortSignal.timeout(CALL_DEADLINE_MS),
        ...(request.signal ? [request.signal] : []),
      ]);
      const wgCode = await wgCodeFor(request, deadline);
      const isWrite = (request.method ?? 'GET') !== 'GET';
      const idempotencyKey = isWrite ? randomUUID() : undefined;
      const state = { unconfirmed: false };
      try {
        const response = await send(request, wgCode, deadline, idempotencyKey, state);
        return await decode(response, request);
      } catch (error) {
        if (!(error instanceof ManaWgError)) {
          throw error;
        }
        if (MEMBERSHIP_GONE_CODES.has(error.code)) {
          onlyWgStore.delete(onlyWgKey);
        }
        const lateFailure =
          uncertainServerError(error.status, error.code) ||
          (error.code === 'invalid_response' && error.status >= 200 && error.status < 300);
        if (isWrite && !error.unconfirmed && (state.unconfirmed || lateFailure)) {
          throw new ManaWgError(error.code, error.status, {
            retryAfterSeconds: error.retryAfterSeconds,
            unconfirmed: true,
            cause: error.cause,
          });
        }
        throw error;
      } finally {
        // flat_list may reveal new memberships, and flat_create may succeed even if its reply is lost.
        if (request.scope === 'account') onlyWgStore.delete(onlyWgKey);
      }
    },
  };
}
