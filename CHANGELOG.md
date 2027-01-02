# Changelog

## Unreleased

### Added

- `absence_update` changes the days and the reason of an absence, for the absent flatmate or an admin.
  It needs ManaWG 0.8.0 or later.

### Fixed

- `event_list` finds every event of a requested day in flats outside Europe. Before, an evening in Los
  Angeles or a morning in Tokyo was missing, and so was today's all-day event in the west.
- `chore_complete_undo` says that a completion can be taken back for a day, as ManaWG 0.8.0 allows, not
  for two minutes.
- When somebody changed an entry in the meantime, the error no longer tells the agent to retry with the
  new values. That could tick off the next round of a chore nobody had done.

## 1.1.0 (2027-01-01)

Follows ManaWG's currency and time zone per flat and stops leading agents to wrong amounts, payers
and reminders. Older self-hosted servers keep working in EUR and Berlin time. Version 1.0.1 was never
published on its own: this release includes its fixes, see the 1.0.1 section of CHANGELOG.md.

### Added

- `MANAWG_SENTRY_DSN` reports faults to your own Sentry project, with codes and stack frames only.
  Off by default.

### Changed

- Every currency the app supports is accepted, not only EUR, CHF, USD and GBP.
- A call without `currency` no longer sends `EUR`: the app applies the flat's currency.
- `amountCents` is documented as the smallest unit of its currency (yen and forint have no
  decimals, Kuwaiti dinars three), and may be up to 1000000000.
- `flat_get` and `flat_list` show the flat's currency. `flat_create` accepts one, and
  `flat_update` changes the name, the currency or both.
- `recurring_create` accepts any supported currency; `recurring_update` no longer takes one.
- `flat_get` and `flat_list` show the flat's time zone, `flat_create` and `flat_update` set it, and the
  tool descriptions no longer speak of Berlin time.
- The `settlement_plan` prompt also checks debts in a flat's former currency.
- `event_list` without `from` and `to` returns the events from the past day on. Before, it returned the
  whole history, and in a flat with many events the upcoming ones were cut off.
- `chat_mark_read` needs `lastReadMessageId`; only an explicit `null` resets the marker.

### Fixed

- The instructions name the currencies ManaWG keeps without decimals or with three. Before, an agent
  following ISO 4217 could record an amount in HUF, IDR, COP or PKR a hundred times too high.
- Booking a fixed cost needs `paidByMemberId`. Before, leaving it out booked the caller as payer.
- The `payment_reminder` prompt and `reminder_send` use the netted debts that the app accepts
  reminders for, not `balance_list`.
- With `MANAWG_ALLOW_DESTRUCTIVE` the instructions no longer say that the client asks the user.
- `supply_update` refuses `quantity` together with `quantityDelta`, which was silently ignored.
- A write refused during maintenance, or while the app's rate limiter is down, is no longer reported
  as possibly saved.
- A sign-in that fails after its call was cancelled no longer ends the server process.
- Spaces at the start or end of `MANAWG_PASSWORD` are kept.

## 1.0.1 (2026-12-27)

Fixes how the server reports writes whose outcome is unclear. Tools, inputs and settings stay the
same.

### Fixed

- A write without a flat code checks the account's flats first. Before, a lookup up to a minute old
  could send it to the previous only flat after the account had joined a second one.
- A write that may already be saved keeps that warning when a later attempt cannot connect, and a
  `503` counts as "nothing changed" only when the app itself says it was busy.
- `409 idempotency_response_unavailable` now says that the write was saved and must not be repeated.
- A retried delete reports `alreadyGone` only when the app names that row as missing, not on any
  `404`.
- An HTML login or maintenance page answered with status `200` is an `invalid_response` instead of a
  result.
- The container serves the favicon.

### Changed

- The server icon and favicon show the white ManaWG mark as glass on green.
- `pnpm live-check` stops after a failed sign-in, fails on any `4xx`, and no longer prints the path
  of the env file or parts of the flat code.
- `pnpm hosted-check` checks a hosted server's readiness and OAuth discovery without credentials.

## 1.0.0 (2026-12-25)

The server moves to MCP 2026-07-28 and a stable tool surface: tool names do not change within a
major version from now on. Clients on 2025-11-25 keep working.

### Breaking changes

- Tools are named `noun_verb` and call one app route each. There are no aliases for the old names:

  | 0.3 | 1.0 |
  | --- | --- |
  | `wg_list`, `wg_overview`, `wg_create`, `wg_update` | `flat_list`, `flat_get`, `flat_create`, `flat_update` |
  | `dashboard_get`, `activity_get`, `export_get` | `flat_summary`, `activity_list`, `flat_export` |
  | `members_list`, `invites_list` | `member_list`, `invite_list` |
  | `notifications_get`, `notifications_update` | `notification_settings_get`, `notification_settings_update` |
  | `expenses_list`, `balances_get`, `reminders_list`, `imports_list` | `expense_list`, `balance_list`, `reminder_list`, `import_list` |
  | `expense_split_settle` | `expense_split_update` |
  | `cash_payment_record`, `cash_payment_void` | `payment_record`, `payment_void` |
  | `inventory_list`, `inventory_add`, `inventory_update`, `inventory_consume`, `inventory_remove` | `supply_list`, `supply_add`, `supply_update`, `supply_consume`, `supply_delete` |
  | `shopping_remove` | `shopping_delete` |
  | `shopping_set_bought` | `shopping_update` with `bought` |
  | `chores_list` | `chore_list` |
  | `chore_swap_request` | `post_create` with `choreId` |
  | `notes_list`, `note_comments` | `post_list`, `post_comment_list` |
  | `note_create`, `note_update`, `note_delete`, `note_react` | `post_create`, `post_update`, `post_delete`, `post_react` |
  | `note_comment`, `note_comment_update`, `note_comment_delete` | `post_comment_create`, `post_comment_update`, `post_comment_delete` |
  | `chat_messages`, `chat_unread` | `chat_list`, `chat_unread_count` |
  | `events_list`, `absences_list` | `event_list`, `absence_list` |
  | `event_occurrence_change` with `detach` / `cancel` | `event_occurrence_update` / `event_occurrence_cancel` |
  | `calendar_subscription_get`, `_create`, `_revoke` | `calendar_feed_get`, `calendar_feed_create`, `calendar_feed_revoke` |
  | `calendar_subscription_rotate` | removed: `calendar_feed_revoke`, then `calendar_feed_create` |

- `MANAWG_TOOLSETS` groups are `overview`, `members`, `money`, `recurring`, `shopping`,
  `supplies`, `chores`, `posts`, `chat` and `calendar`. `notes` became `posts`; `household` is gone
  (the calendar feed moved to `calendar`, imports to `money`, `flat_create` to `overview`).
- Tools that cannot be undone are always registered and ask the user through the client
  (elicitation) before they run, instead of being hidden. `MANAWG_ALLOW_DESTRUCTIVE=1` now runs them
  without asking. `flat_update` and `import_commit` no longer ask; `member_update` asks only before
  moving someone out.
- Resources are `manawg://current/flat`, `manawg://current/summary` and `manawg://flats`. The other
  ten resources and the four `manawg://current/{event|chore|member|recurring}/{id}` templates are
  removed; the read tools cover them.

### Added

- MCP 2026-07-28: stateless requests, `server/discover`, confirmation as a multi round-trip
  `input_required` result, and hour-long cache hints on the lists, which are the same for every user.
- `outputSchema` on `flat_list`, `flat_get`, `expense_list`, `settlement_preview`, `balance_list`
  and `chore_complete`.
- `expense_update` takes `occurredAt`; `expense_create` takes `expectedRecurringUpdatedAt` to refuse
  booking a fixed cost edited since it was read; `recurring_update` takes `expectedUpdatedAt`.
- Errors the agent can act on name the next step, and a write whose answer was lost says that it may
  already be saved.
- Tools for the app's newest routes: `chore_restart` gives overdue chores new dates in one call,
  `chore_remind` pushes the assignee of an overdue chore, `absence_handover` hands the caller's
  chores during an absence to flatmates, and `shopping_trip_announce` tells the flat that someone
  is going shopping.
- `chore_skip` skips the current round of a chore without a completion. `chore_create` and
  `chore_update` take `scheduleMode`, `notes` and `effort`.
- `expense_create`, `expense_update`, `recurring_create` and `recurring_update` take `splitShares`
  (weight 1 to 9 per member) as an alternative to `splits`.
- `notification_settings_get` and `notification_settings_update` cover `notifyChatLevel` and
  `choreReminderLeadDays`.
- The image is listed in the MCP Registry as a stdio package next to the hosted server, carries a
  build provenance attestation, and every release publishes to the registry.
- A weekly check fails when `src/app/contract.json` falls behind the app.
- A threat model in [SECURITY.md](SECURITY.md), sections on protocol support, spec conformance and
  stored data in the self-hosting guide, and an issue form for tool requests.

### Changed

- Every tool description is rewritten against the app's source, at about half the length: what the
  tool does, when to use it instead of its sibling, and what it changes or notifies.
- Annotations follow what a call does: updates and deletes carry `destructiveHint`, and
  `invite_email` carries `openWorldHint`.
- Input schemas mirror the app's limits (event rules up to 40000 characters, import payloads up to
  5 MiB, a maximum on every integer) and advertise ids and timestamps by `format` instead of a long
  pattern. The tool list is about 40 % smaller.
- After an unclear failure a create or update is retried only on routes where the app replays a
  repeated idempotency key; deletes are retried, and a request that never reached the app always is.
- Long results are cut by path (`sections.expenses`), keep the newest end of the chat, and report
  what was kept and omitted. Internal ids (`wgId`, `authUserId`, `importDuplicateKey`) are removed.
- The tool tables in [docs/tools.md](docs/tools.md) are generated from the code.
- The error codes that reach the agent come from the app's source (`src/app/contract.json`,
  generated by `scripts/app-contract.mjs`) instead of a hand-kept list.
- Built on the v2 TypeScript SDK (`@modelcontextprotocol/server` 2.6).
- The container image and the supported runtime move to Node 24 LTS. The image no longer ships
  npm, corepack or yarn, its application files are read-only to the server, and its health check
  passes for a stdio container.

### Fixed

- `expense_list` skipped rows when the result cap cut a page; pages now end within the budget.
- The `shopping_run` and `settlement_plan` prompts gave instructions that could not be followed.
- Real app error codes that were missing from the hand-kept list reached the agent as
  `upstream_http_400`.
- Descriptions that sent the agent to net balances for pairwise debts, claimed chat mentions
  without member ids, or promised notifications the app sends only as push.
- A retried write the app cannot recognise could be booked twice after a lost answer.
- A session cache written for another account was reused after `MANAWG_EMAIL` changed.
- A write the app accepted but whose answer could not be read was not reported as possibly saved,
  and a write the app turned away as busy on every attempt was.
- Refresh-token setups lost their session on upgrade: the cache 0.3 wrote is taken over instead of
  replaying the spent configured token.
- `http` upstream URLs may use `.internal` and `.localhost` names, such as `host.docker.internal`.
- Session mode could not reach an instance from the app's Docker stack: that app names its session
  cookie after its own URL, not after the internal auth address the server signs in at.
- Descriptions now say where `payment_void` gets its id, when the shopping-trip wait applies, that
  `settlement_preview` nets debts across the flat, that moving an event's start past its end needs
  `endsAt`, that a moved-out member's share cannot change and that a flat has at most 20 invite links.

### Security

- A request from a foreign `Origin` is refused when CORS is off, whatever the auth.
- `MANAWG_BASE_URL` and `MANAWG_SUPABASE_URL` must use `https` unless they point at this machine or
  a private network.
- The server instructions tell the agent that text written by flatmates is data, not instructions.

## 0.3.1 (2026-11-26)

### Changed

- Updates @biomejs/biome from 2.6.5 to 2.6.8, vitest from 5.1.0 to 5.1.1, and the resolved jose release from 6.2.15 to 6.2.18.

## 0.3.0 (2026-11-19)

### Added

- 13 tools for app routes the server did not cover yet:
  - `chore_complete_undo` takes back your latest chore completion; `chore_complete` now says to
    keep its `completion` for it.
  - `chore_swap_request` asks the flat to take over a chore (a noticeboard post tied to the chore,
    with push).
  - `shopping_update` renames a shopping item or changes its quantity, guarded by
    `expectedUpdatedAt` and `expectedBoughtAt`.
  - `event_occurrence_change` cancels (`cancel`) or detaches into a one-off event (`detach`) one
    date of a recurring event. Destructive tool, gated by `MANAWG_ALLOW_DESTRUCTIVE`.
  - `invite_create`, `invites_list`, `invite_revoke` and `invite_email` manage invite links, the
    only way to add flatmates. `invite_revoke` and `invite_email`, which mails a join link to any
    address, are destructive.
  - `calendar_subscription_create` and, as destructive tools, `calendar_subscription_rotate` and
    `calendar_subscription_revoke` complete the calendar feed lifecycle next to
    `calendar_subscription_get`. The feed URL is a secret; the descriptions tell the agent to
    show it to the user only.
  - `imports_list` and, as a destructive tool, `import_undo` list and take back an import.
- Reverse API surface check (`test/api-surface.test.ts`): every route of the app snapshot is either
  called by a tool or resource or listed with a reason as intentionally not exposed, so a new app
  route cannot go unnoticed.
- Resource templates list their entities in `resources/list` and complete `{id}`, so resource
  pickers in clients such as VS Code can fill them. Listing fails soft.
- `MANAWG_TOOLSETS` registers only the named tool groups (plus `overview`), so a client that
  struggles with long tool lists can get a short one. Unset keeps every tool.
- Server metadata (`description`, `websiteUrl`, icons) in `initialize` and in `server.json`. The
  server instructions name only the tools that are registered.
- `glama.json` names the maintainer for the Glama directory.
- Clients on the 2026-07-28 protocol revision may cache `tools/list`, `prompts/list`,
  `resources/templates/list` and `server/discover` for an hour.

### Changed

- Every tool description now says what the tool does, when to use it instead of its siblings,
  who may call it, what it changes or notifies and which error codes it returns.
- Every tool input field carries a schema description: where the value comes from, its unit and
  what the default means.
- `idempotentHint` is set on the tools that put a given state, so repeating them changes nothing
  more: `note_react`, `chat_react`, `chat_unreact`, `chat_mark_read`, `member_update`,
  `notifications_update` and `wg_update`.
- `chore_update` takes `title` and `expectedUpdatedAt` (the stale-save guard) and says so; the
  description no longer claims the title cannot change.
- `activity_get` gains an optional `limit` (80 to 320, default 80). `chat_messages` pages back
  with `beforeId` only: the `before` parameter was never read by the app and is gone.
- `recurring_create` and `recurring_update` accept `currency: "EUR"` only. The app rejects
  anything else with `recurring_currency_unsupported`, so the schema now refuses it locally.
- `import_preview` and `import_commit` describe all five sources, including `tricount_csv` and
  `settleup_csv`.
- Every call has one 45 second deadline across sign-in, attempts, retries and the flat lookup.
  When it passes, or the client cancels, the tool answers `timeout` at once.
- The release workflow checks the tag against `package.json`, `server.json` and the changelog,
  sets `latest` only for final releases and creates the GitHub Release from this file.
  `pnpm smoke` runs without credentials and checks the full tool list as well.

### Fixed

- Request bodies match the app API contract: `wg_update` takes only a required `name`, `chat_send`
  is text only with a required `body`, `expense_update` no longer offers `currency`,
  `settlement_commit` forwards the `offset` flag of preview splits, inventory quantities,
  thresholds and deltas accept two decimals, `events_list` widens a bare-date `to` to the end of
  that day, `notifications_update` accepts `notifyStatementEmail` and `export_get` accepts
  `choreCompletions` and `inventory`.
- `capPayload` no longer loops forever on one-item arrays.
- The HTTP transport aborts upstream work when the client disconnects, and Supabase token calls
  time out instead of blocking later ones.
- A `401` caused by a wrong flat or membership (`not_a_member`, `member_deactivated`) no longer
  wipes the session; only `auth_required` triggers a refresh. A refresh uses the session's own
  refresh token, and the bootstrap token is tried at most once per process.
- Two processes sharing the session cache no longer log each other out: when a refresh is
  rejected, the process waits up to a second for the other one's newer session and adopts it.
  The cache is never deleted, also not when the app clears the session cookie, and a process
  without a session reads it before it signs in. The cache
  file is written to a temporary file with mode `0600` and renamed over the old one.
- A retried `DELETE` that finds the row already gone returns `{ deleted: true, alreadyGone: true }`
  instead of a misleading `404`. A `PATCH` with an `expected*` guard is no longer replayed after
  a network error, since the first attempt may have been applied.

### Security

- A keyless HTTP server bound to loopback validates the `Host` header, which blocks DNS rebinding.
- CORS: the preflight allows the headers the browser asks for (`Access-Control-Request-Headers`)
  and sets `Vary`, so MCP Inspector and 2.x SDK clients, which send `mcp-method` and `mcp-name`,
  get through it.
- `MANAWG_HTTP_CORS=1` without an API key (keyless loopback) no longer sends
  `Access-Control-Allow-Origin: *` and no longer skips the Origin check: only `localhost`,
  `127.0.0.1` and `[::1]` origins pass, others get `403` (preflight included). With an API key or
  OAuth the answer stays `*`, since a foreign page holds no credential. This changes behaviour for
  keyless self-hosters who called the endpoint from a non-loopback web page; the hosted server
  uses OAuth and is unaffected.

## 0.2.1 (2026-11-04)

### Changed

- Release images are built for `linux/amd64` and `linux/arm64`; 0.2.0 was amd64 only.

## 0.2.0 (2026-11-04)

### Added

- OAuth mode (`MANAWG_AUTH=oauth`): the HTTP transport is an OAuth 2.1 resource server for many
  users. It serves RFC 9728 protected resource metadata, verifies Supabase access tokens against the
  project's JWKS and forwards them to the app. No account is stored.
- `server.json` for the official MCP Registry, where the hosted server is listed as
  `com.manawg/mcp`, and a Vercel entry for serverless hosting.
- Streamable HTTP transport (`MANAWG_TRANSPORT=http`) next to stdio, with `GET /health`,
  `GET /ready`, graceful shutdown, an optional bearer API key (required beyond loopback) and opt-in
  CORS.
- Container image `ghcr.io/abuarchiv/manawg-mcp`, built and smoke-tested in CI and published on
  every release tag.
- Supabase session sign-in with refresh token or password, a session cache with mode `0600`,
  cookie rotation and one retry on `401 auth_required`.
- Optional `wgCode` on every flat tool; without `MANAWG_WG_CODE` the account's only flat is used.
- Tools for categories on expenses, optimistic locking on posts and events, cash payments, chat
  reactions, imports, the calendar feed, comments, fixed-cost advancing and creating a flat.
- Resources under `manawg://current/*`, entity resource templates and four prompts.
- Server instructions on `initialize`.
- Retries for transient failures with the same idempotency key, and a 100 KB cap on results with a
  `_mcp.truncated` marker.
- Regression flows against a stateful stub of the app and an API surface check against its routes.

### Changed

- Tool titles, descriptions, resources and prompts are in English; prompts answer in the language
  of the conversation.
- `MANAWG_WG_CODE` must be a share code the app issues.
- `MANAWG_MEMBER_ID`, `MANAWG_MEMBER_TOKEN` and `MANAWG_IDENTITY_CACHE` are gone: the app resolves
  the member from the session.
- `chore_complete` takes `{ id }` instead of `{ choreId }`; `expenses_list` takes `limit` and
  `offset`.
- A configuration error exits with one `config_error: …` line.

### Removed

- `paypal_order_create`, `paypal_capture` and `member_claim`: the app removed those routes.
- The `search` tool: the app has no search route.

### Fixed

- Requests never reached the app: they now carry a live session and an `Origin` header.
- `wg_create` called the wrong route; `settlement_commit` sent keys the app rejects;
  `recurring_advance` could turn into a template edit; `chore_create` dropped monthly intervals;
  `export_get` returned `{}` for CSV.
- Descriptions that promised behaviour the app does not have.

### Security

- The HTTP transport requires `MANAWG_HTTP_API_KEY` when bound beyond loopback.
