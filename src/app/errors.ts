/**
 * Error vocabulary shared by the client, tools and resources. Upstream response
 * bodies are never forwarded: only codes on this allowlist reach the model.
 */

import { APP_ERROR_CODES } from './contract.js';

const SAFE_ERROR_MESSAGE = 'ManaWG request failed';

/** Codes the MCP server raises itself. */
const LOCAL_CODES = [
  'auth_failed',
  'confirmation_declined',
  'confirmation_unavailable',
  'invalid_response',
  'no_wg_membership',
  // Answered by ManaWG servers up to 0.6, whose fixed costs exist only in EUR.
  'recurring_currency_unsupported',
  'timeout',
  'upstream_network_error',
  'upstream_unreachable',
  'wg_code_required',
];

/** Codes allowed to reach the model; any other upstream text is replaced by a status-derived code. */
export const SAFE_CODES: ReadonlySet<string> = new Set([...APP_ERROR_CODES, ...LOCAL_CODES]);

export class ManaWgError extends Error {
  readonly code: string;
  readonly status: number;
  readonly retryAfterSeconds?: number;
  /** A write whose answer was lost: it may or may not have been saved. */
  readonly unconfirmed: boolean;

  constructor(
    code: string,
    status: number,
    options: { retryAfterSeconds?: number; unconfirmed?: boolean; cause?: unknown } = {},
  ) {
    super(`${SAFE_ERROR_MESSAGE}: ${code}`, { cause: options.cause });
    this.name = 'ManaWgError';
    this.code = code;
    this.status = status;
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.unconfirmed = options.unconfirmed ?? false;
  }
}

export function isSafeCode(value: unknown): value is string {
  return typeof value === 'string' && SAFE_CODES.has(value);
}

/** What the model should do next, for codes it can resolve itself. */
const NEXT_STEP: Record<string, string> = {
  wg_code_required: 'the account belongs to several flats: call flat_list and pass wgCode',
  no_wg_membership: 'the account belongs to no flat yet: create or join one in the ManaWG app',
  upstream_unreachable: 'the ManaWG app could not be reached, nothing was changed: try again later',
  confirmation_declined: 'the user did not confirm, nothing was changed',
  confirmation_unavailable:
    'this client cannot ask the user to confirm, so the action is left to the ManaWG app',
  version_conflict:
    'someone changed it in the meantime: read it again and retry with the new values',
};

function nextStep(code: string): string | undefined {
  if (NEXT_STEP[code]) return NEXT_STEP[code];
  if (code.endsWith('_changed')) return NEXT_STEP.version_conflict;
  if (code.endsWith('_not_found'))
    return 'the id is unknown or was deleted: list the items for a current id';
  return undefined;
}

/** Model-facing text for any failure: allowlisted code, next step and retry hint only. */
export function describeError(error: unknown): string {
  if (!(error instanceof ManaWgError)) {
    return SAFE_ERROR_MESSAGE;
  }
  // The final attempt can fail before sending even though a previous attempt reached the app.
  const hint =
    error.code === 'idempotency_response_unavailable' && error.status === 409
      ? 'the write was saved but its response is unavailable: read it back and do not repeat it'
      : error.unconfirmed
        ? 'the change may already be saved: read it back before trying again'
        : nextStep(error.code);
  const retry =
    error.retryAfterSeconds === undefined ? '' : ` retry_after_s=${error.retryAfterSeconds}`;
  return `${error.message}${hint ? ` (${hint})` : ''}${retry}`;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** One server-side log line for a failed tool call or resource read; codes and names only, never upstream bodies. */
export function describeFailure(source: string, error: unknown): string {
  if (error instanceof ManaWgError) {
    const retry =
      error.retryAfterSeconds !== undefined ? ` retry_after_s=${error.retryAfterSeconds}` : '';
    // The cause stays out of the model-facing message; the operator needs it to tell a bad
    // password from an outage.
    const cause = error.cause === undefined ? '' : ` cause=${errorMessage(error.cause)}`;
    const unconfirmed = error.unconfirmed ? ' unconfirmed=true' : '';
    return `failure source=${source} code=${error.code} status=${error.status}${retry}${unconfirmed}${cause}`;
  }
  const name = error instanceof Error ? error.name : typeof error;
  const stack = error instanceof Error && error.stack ? `\n${error.stack}` : '';
  return `failure source=${source} kind=internal name=${name}${stack}`;
}

/** Logs the cause server-side and returns the text the model is allowed to see. */
export function reportFailure(source: string, error: unknown): string {
  console.error(describeFailure(source, error));
  return describeError(error);
}
