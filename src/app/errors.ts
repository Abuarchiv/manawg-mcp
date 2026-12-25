/**
 * Error vocabulary shared by the client, tools and resources. Upstream response
 * bodies are never forwarded: only codes on this allowlist reach the model.
 */

const SAFE_ERROR_MESSAGE = 'ManaWG request failed';

/** The only validation-style code whose `details` snippet is passed through. */
export const DETAIL_SAFE_CODE = 'validation_errors';

export const SAFE_UPSTREAM_CODES = new Set([
  'absence_not_found',
  'absence_overlaps_existing',
  'access_denied',
  'account_deletion_pending',
  'active_invalid',
  'admin_required',
  'already_admin',
  'already_joined',
  'already_member',
  'already_settled',
  'already_voided',
  'amount_invalid',
  'announcement_changed',
  'announcement_not_found',
  'announcement_resolved',
  'auth_failed',
  'auth_required',
  'bad_request',
  'before_cursor_incomplete',
  'before_id_invalid',
  'before_invalid',
  'body_invalid',
  'bought_invalid',
  'busy_retry',
  'calendar_feed_not_found',
  'calendar_subscription_not_found',
  'category_invalid',
  'channel_invalid',
  'chore_already_completed',
  'chore_changed',
  'chore_not_found',
  'chore_occurrence_changed',
  'comment_invalid',
  'comment_not_found',
  'completed_at_invalid',
  'completion_not_found',
  'conflict',
  'content_invalid',
  'content_locked',
  'creator_name_invalid',
  'cross_origin_blocked',
  'currency_invalid',
  'database_error',
  'date_range_invalid',
  'db_error',
  'debt_changed',
  'debtor_opted_out',
  'delta_invalid',
  'description_invalid',
  'due_date_invalid',
  'due_date_out_of_range',
  'edit_not_allowed',
  'email_exists',
  'email_not_confirmed',
  'emoji_invalid',
  'empty_message',
  'empty_payload',
  'empty_update',
  'ends_at_invalid',
  'ends_before_start',
  'event_changed',
  'event_not_found',
  'events_window_too_large',
  'exception_limit_reached',
  'expected_occurrence_invalid',
  'expected_quantity_invalid',
  'expected_quantity_required',
  'expected_state_invalid',
  'expected_updated_at_invalid',
  'expected_updated_at_required',
  'expense_changed',
  'expense_conflict',
  'expense_has_settled_shares',
  'expense_not_found',
  'export_incomplete',
  'feature_disabled',
  'forbidden',
  'format_invalid',
  'from_invalid',
  'id_invalid',
  'idempotency_conflict',
  'idempotency_key_required',
  'idempotency_key_unavailable',
  'idempotency_response_invalid',
  'idempotency_response_pending',
  'idempotency_response_unavailable',
  'idempotency_retryable',
  'image_invalid',
  'image_not_found',
  'image_removed',
  'import_not_found',
  'import_settled',
  'incomplete_payload',
  'insufficient_stock',
  'internal_error',
  'interval_invalid',
  'invalid_amount',
  'invalid_body',
  'invalid_consume_delta',
  'invalid_cursor',
  'invalid_date_range',
  'invalid_email',
  'invalid_event_date',
  'invalid_event_time',
  'invalid_filter',
  'invalid_format',
  'invalid_image_key',
  'invalid_interval',
  'invalid_json',
  'invalid_member_state',
  'invalid_operation',
  'invalid_quantity',
  'invalid_reference',
  'invalid_response',
  'invalid_role',
  'invalid_share_code',
  'invalid_shopping_qty',
  'invalid_skip_indexes',
  'invalid_split_total',
  'invalid_state',
  'invalid_token',
  'inventory_item_duplicate',
  'inventory_purchase_changed',
  'invite_limit_reached',
  'invite_not_found',
  'invite_rate_limited',
  'item_not_found',
  'joining_disabled',
  'kind_invalid',
  'limit_exceeded',
  'limits_exceeded',
  'location_invalid',
  'mail_unavailable',
  'mapping_incomplete',
  'member_context_changed',
  'member_deactivated',
  'member_id_invalid',
  'member_ids_invalid',
  'member_inactive',
  'member_limit_reached',
  'member_not_found',
  'member_not_in_wg',
  'member_not_linked',
  'member_not_verified',
  'mentions_invalid',
  'message_deleted',
  'message_id_invalid',
  'message_not_found',
  'migration_read_only',
  'missing_parameter',
  'name_changed',
  'name_invalid',
  'name_taken',
  'no_content',
  'no_new_data',
  'no_open_debt',
  'no_open_splits',
  'no_wg_membership',
  'not_a_member',
  'not_admin',
  'not_creditor',
  'not_found',
  'not_latest_completion',
  'not_owner',
  'not_party',
  'not_party_to_debt',
  'not_payer',
  'not_recurring',
  'not_split_party',
  'not_verified',
  'occurred_at_invalid',
  'occurrence_changed',
  'occurrence_not_found',
  'order_id_invalid',
  'out_of_stock',
  'pagination_invalid',
  'paid_by_must_include_caller',
  'paused_invalid',
  'payload_changed',
  'payload_too_large',
  'payment_not_found',
  'payment_voided',
  'pinned_invalid',
  'preview_hash_required',
  'quantity_invalid',
  'quiet_hours_invalid',
  'rate_limit_exceeded',
  'rate_limited',
  'rate_limiter_unavailable',
  'reaction_invalid',
  'reason_invalid',
  'recurrence_invalid',
  'recurrence_type_invalid',
  'recurring_currency_unsupported',
  'recurring_due_at_invalid',
  'recurring_expense_already_advanced',
  'recurring_expense_changed',
  'recurring_expense_fields_required',
  'recurring_expense_invalid',
  'recurring_expense_not_booked',
  'recurring_expense_not_found',
  'recurring_paused',
  'refresh_ids_invalid',
  'reminder_cooldown',
  'reminder_rate_limited',
  'reply_to_invalid',
  'reply_to_not_found',
  'role_required',
  'same_member',
  'section_invalid',
  'server_error',
  'service_unavailable',
  'session_expired',
  'settled_invalid',
  'settlement_changed',
  'settlement_review_invalid',
  'settlement_review_required',
  'share_code_exhausted',
  'shopping_empty',
  'shopping_item_changed',
  'shopping_item_duplicate',
  'sort_invalid',
  'sort_unsupported',
  'source_path_invalid',
  'split_already_offset',
  'split_not_found',
  'splits_duplicate_debtor',
  'splits_invalid',
  'splits_required_with_amount',
  'splits_sum_mismatch',
  'starts_at_invalid',
  'status_change_not_allowed',
  'status_invalid',
  'threshold_invalid',
  'timeout',
  'title_invalid',
  'to_invalid',
  'too_many_requests',
  'too_many_rows',
  'unauthorized',
  'undo_expired',
  'undo_invalid',
  'unit_invalid',
  'unsupported_currency',
  'unverified_provider',
  'upstream_error',
  'user_banned',
  'user_not_found',
  'validation_errors',
  'version_conflict',
  'wg_code_required',
  'wg_create_rate_limited',
  'wg_not_found',
  'wg_update_forbidden',
  'wg_update_invalid',
]);

export class ManaWgError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: string;
  readonly retryAfterSeconds?: number;

  constructor(
    code: string,
    status: number,
    options: { details?: string; retryAfterSeconds?: number; cause?: unknown } = {},
  ) {
    super(`${SAFE_ERROR_MESSAGE}: ${code}`, { cause: options.cause });
    this.name = 'ManaWgError';
    this.code = code;
    this.status = status;
    this.details = options.details;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}

export function isSafeCode(value: unknown): value is string {
  return typeof value === 'string' && SAFE_UPSTREAM_CODES.has(value);
}

/** What the model should do next for codes it can resolve itself. */
const NEXT_STEP: Record<string, string> = {
  wg_code_required: 'the account belongs to several flats: call wg_list and pass wgCode',
  no_wg_membership: 'the account belongs to no flat yet: create or join one in the ManaWG app',
};

/** Model-facing text for any failure: allowlisted code, details and retry hint only. */
export function describeError(error: unknown): string {
  if (!(error instanceof ManaWgError)) {
    return SAFE_ERROR_MESSAGE;
  }
  let message = error.message;
  const next = NEXT_STEP[error.code];
  if (next) {
    message = `${message} (${next})`;
  }
  if (error.details) {
    message = `${message} (${error.details})`;
  }
  if (error.retryAfterSeconds !== undefined) {
    message = `${message} retry_after_s=${error.retryAfterSeconds}`;
  }
  return message;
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
    return `failure source=${source} code=${error.code} status=${error.status}${retry}${cause}`;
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
