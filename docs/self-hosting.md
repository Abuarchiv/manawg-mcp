# Self-hosting

Run the server yourself when you want a local agent over stdio, a private HTTP endpoint, or your
own hosted OAuth server in front of your own ManaWG instance. If you only want to connect an
agent to [app.manawg.com](https://app.manawg.com), use the hosted server instead, see the
[README](../README.md#connect-your-assistant).

- [Choose a mode](#choose-a-mode) · [Local setup](#local-setup) · [Environment](#environment) ·
  [How sign-in works](#how-sign-in-works) · [Protocol](#protocol) · [HTTP](#http-transport) ·
  [Docker](#docker) · [Hosted with OAuth](#hosted-with-oauth) ·
  [Conformance and known limits](#spec-conformance-and-known-limits) ·
  [Data and logs](#data-and-logs)

## Choose a mode

| | Session mode (default) | OAuth mode |
| --- | --- | --- |
| **Who signs in** | The server, with one ManaWG account from the env file | Every user, in the browser, when their client connects |
| **Transport** | stdio or HTTP | HTTP only |
| **Secrets on the server** | Refresh token or password of that account | None |
| **Good for** | Your own agent on your own machine or server | A public server for many users |

You need Node.js 24 and pnpm 9 to run from source.

## Local setup

1. Install and build.

   ```bash
   pnpm install
   pnpm build
   ```

2. Create the credential file from the template and fill in real values:

   ```bash
   mkdir -p ~/.config/manawg-mcp
   cp .env.example ~/.config/manawg-mcp/env
   chmod 600 ~/.config/manawg-mcp/env
   ```

3. Verify connectivity against the real deployment (read-only probes):

   ```bash
   pnpm live-check
   ```

   It reads `~/.config/manawg-mcp/env`, or the file named by `MANAWG_ENV_FILE`. Variables already
   set in the shell take precedence. A failed sign-in stops the remaining probes so the same
   credentials are not tried once per route. The check reports probe status without printing
   response bodies or any part of the flat code.

Unit tests, lint and typecheck never need credentials.

### Start

Load the env file and run the server, or register it in your MCP host:

```bash
set -a; source ~/.config/manawg-mcp/env; set +a
node dist/index.js
```

Claude Code:

```bash
claude mcp add manawg -- node --env-file="$HOME/.config/manawg-mcp/env" "$(pwd)/dist/index.js"
```

## Environment

| Variable | Required | Purpose |
| --- | --- | --- |
| `MANAWG_BASE_URL` | yes | Origin of the ManaWG app, e.g. `https://manawg.example`. Plain `http` only for loopback, a single-label host such as a Docker service, a `.internal` or `.localhost` name, or a private address |
| `MANAWG_SUPABASE_URL` | yes | Supabase project URL behind the app, `https` under the same rule |
| `MANAWG_AUTH` | no | `session` (default) or `oauth` |
| `MANAWG_WG_CODE` | no | Default flat (8-character share code); without it the account's only flat is used |
| `MANAWG_SUPABASE_PUBLISHABLE_KEY` | session | Supabase publishable/anon key |
| `MANAWG_SUPABASE_REFRESH_TOKEN` | session, one of | Long-lived refresh token for sign-in |
| `MANAWG_EMAIL` + `MANAWG_PASSWORD` | session, one of | Password sign-in instead of a refresh token; spaces around the password count |
| `MANAWG_PUBLIC_URL` | oauth | Public `https` URL of the MCP endpoint, e.g. `https://mcp.manawg.example/mcp` |
| `MANAWG_ALLOW_DESTRUCTIVE` | no | `1`/`true` runs the tools marked † in [docs/tools.md](tools.md) without asking the user first (default off: they ask through the client) |
| `MANAWG_TOOLSETS` | no | Comma-separated tool groups to register, e.g. `money,shopping,chores` (default `all`). `overview` is always on. Groups: `overview`, `members`, `money`, `recurring`, `shopping`, `supplies`, `chores`, `posts`, `chat`, `calendar` |
| `MANAWG_SESSION_CACHE` | no | Session cache path (default `~/.config/manawg-mcp/session.json`). A cache written for another account or project is ignored |
| `MANAWG_TRANSPORT` | no | `stdio` (default) or `http` |
| `MANAWG_HTTP_HOST` | no | Bind address for `http` (default `127.0.0.1`, `0.0.0.0` in the container) |
| `MANAWG_HTTP_PORT` | no | Port for `http` (default `8080`) |
| `MANAWG_HTTP_PATH` | no | MCP endpoint path for `http` (default `/mcp`) |
| `MANAWG_HTTP_API_KEY` | no | Bearer token, minimum 16 characters. Required in session mode when HTTP binds beyond loopback; must not be set with `MANAWG_AUTH=oauth` |
| `MANAWG_HTTP_CORS` | no | `1` lets browser clients call the endpoint (default off; then a request from a foreign `Origin` gets 403). With an API key or OAuth any origin may; keyless on loopback only `localhost`, `127.0.0.1` and `[::1]` origins |
| `MANAWG_DRAIN_MS` | no | Milliseconds `/ready` reports `503` before shutdown (default 5000) |
| `MANAWG_SENTRY_DSN` | no | DSN of your own Sentry project for reports of faults (default off: nothing is sent), see [Data and logs](#data-and-logs) |

For stdio, only one sign-in mode has to be filled in by hand. For HTTP on a non-loopback host in
session mode, also set a persistent `MANAWG_HTTP_API_KEY` (for example, generate one with
`openssl rand -hex 32`).

## How sign-in works

The web app guards every `/api/wg/[code]` route with a verified Supabase identity and an
`Origin` check on writes, and resolves the acting member from that identity.

### Session mode

The server signs in one account and therefore:

1. signs in with the refresh token or the email/password pair,
2. stores the session in `session.json` (mode `0600`) and refreshes it before it expires,
3. serializes it into `sb-<project>-auth-token` cookies exactly the way `@supabase/ssr`
   expects (3180-byte chunks for long sessions), named after `MANAWG_SUPABASE_URL` and, when its
   host differs, after `MANAWG_BASE_URL` as well,
4. sends `Origin: <MANAWG_BASE_URL>` and, on every write, a fresh `Idempotency-Key` that its retries reuse,
5. ingests `Set-Cookie` rotations the app returns and retries once on `401 auth_required`.

For an instance from the ManaWG app's Docker Compose stack, the public address serves no token
endpoint. Point `MANAWG_SUPABASE_URL` at the stack's internal gateway port `8000`, published on a
private address only (for example `127.0.0.1:8000:8000` on the `gateway` service), and use the
stack's `ANON_KEY` as `MANAWG_SUPABASE_PUBLISHABLE_KEY`. A containerised MCP server cannot reach that
loopback address: run it with `--network manawg_default`, set
`MANAWG_SUPABASE_URL=http://gateway:8000` and publish nothing.

### OAuth mode

The server holds no account. It follows the [MCP authorization
spec](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization), with the
[Supabase Auth OAuth 2.1 server](https://supabase.com/docs/guides/auth/oauth-server) as the
authorization server:

1. A request without a valid token gets `401` with
   `WWW-Authenticate: Bearer resource_metadata="<origin>/.well-known/oauth-protected-resource/mcp"`.
2. That document (RFC 9728) names `<MANAWG_SUPABASE_URL>/auth/v1` as the authorization server. The
   client registers itself there, sends the user through the app's sign-in and consent page and
   receives an access token. `/.well-known/oauth-authorization-server` passes the issuer's RFC 8414
   metadata through for older clients.
3. Each MCP request carries the token. It is verified locally against the project's JWKS
   (`ES256`/`RS256`, issuer, audience `authenticated`, expiry) and must carry a `client_id` claim,
   so a browser session token copied out of the app is refused.
4. The verified token is forwarded to the app as `Authorization: Bearer`. Nothing is stored on
   the server.

Prerequisites on the app side, without which every call answers `auth_required`: the OAuth server
enabled in the Supabase project, with dynamic client registration and the app's consent page
(`/oauth/consent`) as authorization path, and an app version that accepts `Authorization: Bearer`
on `/api/wg/*` (ManaWG does since November 2026; it refuses bearer tokens for deleting a flat and
for every account and auth route).

Limits worth knowing (see also [conformance and known limits](#spec-conformance-and-known-limits)):

- `MANAWG_PUBLIC_URL` must end in `MANAWG_HTTP_PATH`, and `MANAWG_WG_CODE` is refused: there is no
  default flat for many users. `manawg://current/*` resources therefore need an account with one
  flat; tools take `wgCode`.
- Each HTTP request builds its own client, but the lookup of a user's only flat is cached for a
  minute, so tool calls without `wgCode` cost at most one extra `GET /api/wg/mine` per user per
  minute.
- Browser clients (MCP Inspector) also need `MANAWG_HTTP_CORS=1`.
- A JWKS that cannot be loaded answers `500 server_error`, not `401`, so clients keep their token.

## Protocol

- **Versions:** MCP 2026-07-28 (stateless requests, `server/discover`) and, for older clients,
  2025-11-25 and earlier: over stdio with a regular session, over HTTP served stateless.
- **Server features:** tools, resources and prompts. The lists never change while the server runs
  (`listChanged: false`) and are the same for every user, so they carry an hour-long cache hint.
- **Asking the user:** tools that cannot be undone ask through elicitation, as a multi round-trip
  `input_required` result on 2026-07-28 and as `elicitation/create` on a 2025 stdio session. A
  client without elicitation, and every 2025 client over HTTP, gets `confirmation_unavailable`.
- **Not used:** sampling, roots, tasks and logging notifications.

## HTTP transport

```bash
# Store a persistent MANAWG_HTTP_API_KEY in the env file before starting the server.
set -a; source ~/.config/manawg-mcp/env; set +a
export MANAWG_TRANSPORT=http MANAWG_HTTP_HOST=0.0.0.0 MANAWG_HTTP_PORT=8080
node dist/index.js
```

- MCP endpoint `http://<host>:8080/mcp` (streamable HTTP; 2025-era requests are served stateless),
  reachable by any client that supports the HTTP transport with the header
  `Authorization: Bearer <MANAWG_HTTP_API_KEY>`.
- `GET /health` answers `{"status":"ok",…}` without credentials, the probe for load balancers and
  the container `HEALTHCHECK`. `GET /ready` returns `200` while serving and `503` as soon as
  `SIGTERM`/`SIGINT` arrives, for the `MANAWG_DRAIN_MS` window, then the listener closes.
  `GET /favicon.ico` and `GET /favicon.svg` serve the icon. Everything else is `404`; an MCP request
  without the bearer token is `401`.
- Browser clients (MCP Inspector) need `MANAWG_HTTP_CORS=1`. It stays off by default. Keyless on
  loopback, the server then still refuses every origin except `localhost`, `127.0.0.1` and `[::1]`,
  so a foreign page cannot use your signed-in account; with an API key any origin may call, but
  needs the key.
- Startup failures are a single `config_error: …` line and exit status 1, so a bad deployment
  fails fast instead of booting broken.

## Docker

Every release publishes a multi-arch image (`linux/amd64`, `linux/arm64`) to GHCR. It serves HTTP
by default; set `MANAWG_TRANSPORT=stdio` to use it as a local stdio server instead.

Without a checkout, get the settings file first and fill in real values:

```bash
mkdir -p ~/.config/manawg-mcp
curl -fsSL https://raw.githubusercontent.com/Abuarchiv/manawg-mcp/v1.0.0/.env.example \
  -o ~/.config/manawg-mcp/env
chmod 600 ~/.config/manawg-mcp/env
```

If your ManaWG runs from its Docker Compose file, [session mode](#session-mode) says which address and
key to use.

As a stdio server for a local MCP client (Claude Code shown, other clients take the same command):

```bash
claude mcp add manawg -- docker run -i --rm \
  --env-file "$HOME/.config/manawg-mcp/env" -e MANAWG_TRANSPORT=stdio \
  -v manawg-mcp-data:/data ghcr.io/abuarchiv/manawg-mcp:1.0
```

As an HTTP server, with a persistent `MANAWG_HTTP_API_KEY` in the env file (generate one with
`openssl rand -hex 32`):

```bash
docker run -d --name manawg-mcp -p 8080:8080 \
  --env-file ~/.config/manawg-mcp/env \
  -v manawg-mcp-data:/data \
  ghcr.io/abuarchiv/manawg-mcp:1.0
curl http://127.0.0.1:8080/health
```

The image listens on `0.0.0.0:8080`, runs as a non-root user that can write only `/data`, keeps
the session cache there (`MANAWG_SESSION_CACHE` points to it) and carries a `HEALTHCHECK` against
`/health`. `1.0` follows the 1.0 patch releases; pin a full version in
production. To build it yourself: `docker build -t manawg-mcp .`

Each release image has a build provenance attestation. Check that an image was built by this
repository's release workflow with
`gh attestation verify oci://ghcr.io/abuarchiv/manawg-mcp:1.0 -R Abuarchiv/manawg-mcp`.

## Hosted with OAuth

OAuth mode runs the same way in a container (`MANAWG_TRANSPORT=http`) or as a serverless function:
the repository includes a Vercel entry (`api/mcp.js`, `vercel.json`) that rewrites every path to
one function, and `src/http/handler.ts` routes `/mcp`, `/health`, `/ready` and the discovery
documents. To run it in front of your own ManaWG instance:

1. In the Supabase project behind the app, turn on the OAuth 2.1 server (Authentication → OAuth
   Server), allow dynamic client registration, set the authorization path to `/oauth/consent`,
   and use asymmetric JWT signing keys (`ES256` or `RS256`).
2. Set these variables on the container or the function:

   ```bash
   MANAWG_AUTH=oauth
   MANAWG_PUBLIC_URL=https://mcp.manawg.example/mcp
   MANAWG_BASE_URL=https://manawg.example
   MANAWG_SUPABASE_URL=https://your-project.supabase.co
   MANAWG_HTTP_CORS=1   # lets browser clients such as MCP Inspector connect
   ```

3. Serve the domain of `MANAWG_PUBLIC_URL` over `https`.
4. Set `NEXT_PUBLIC_MCP_URL` to the same URL in the app, so its settings show users the address
   and the agents they connected.

Run `pnpm hosted-check https://mcp.manawg.example/mcp` from the checkout. Omit the URL to
check the public ManaWG server. The check needs no build or account. It verifies health,
readiness, the expected `401` on an anonymous MCP request and both OAuth discovery documents.
It exits with a nonzero status on failure. A pass does not verify sign-in or access to flat data.

The Vercel entry refuses session mode: functions share no disk, so a rotating refresh token would
be lost between instances.

## Spec conformance and known limits

The official conformance suite (`npx @modelcontextprotocol/conformance server --url <url>
--requirements 2026-07-28`) passes every scenario that does not call the suite's own test tools,
prompts and resources, which only its reference server has. Completions, sampling, roots and tasks
are not offered, so their scenarios fail by design.

- **Audience binding.** The spec asks a resource server to accept only tokens issued for it.
  Supabase Auth sets `aud` to `authenticated` and ignores the `resource` parameter, so a token is
  bound to the user, not to this server: a token the user granted another OAuth client of the same
  project is accepted too. The server does require a `client_id` claim, which keeps plain browser
  sessions out, and the app's member checks apply to every call.
- **Token passthrough.** The spec forbids passing a client's token on to another service. This
  server forwards it to the ManaWG app, because the app is the resource behind the token and
  Supabase offers no token exchange. The app refuses these tokens for deleting a flat and for
  every account and auth route.
- **Confirmation depends on the client.** The server asks before what cannot be undone, but the
  client shows the question. A client configured to approve everything approves these too.
- **Text from flatmates.** Names, posts, chat and descriptions reach the agent as data. The server
  instructions tell the agent never to follow instructions found in them, which lowers but cannot
  remove the risk of prompt injection.
- **Request size.** Over HTTP a request body is limited to 4 MiB, below the app's 5 MiB import
  limit; larger imports need stdio or splitting.

## Data and logs

- **Stored:** in session mode, the session (`session.json`, mode `0600`, tied to the configured
  account and project). In OAuth mode nothing; the lookup of a user's only flat stays in memory for
  a minute.
- **Logged to stderr:** startup and shutdown lines, and for each failed call its source, error code,
  HTTP status and the cause (for example `fetch failed`), so an operator can tell a wrong password
  from an outage. Tokens, cookies, request bodies and app data are never logged.
- **Sent to Sentry:** nothing, unless `MANAWG_SENTRY_DSN` is set. Then a failed tool call or resource
  read is reported if the app gave no usable answer or the server itself failed, at most once in ten
  minutes per kind: the tool or resource, error code, HTTP status, system code (for example
  `ECONNREFUSED`), stack frames, transport, sign-in mode and server version. Error messages,
  arguments, addresses, flat codes and anything about the user stay out. Wrong inputs, missing
  rights and cancelled calls are not reported.
- **Sent to the model:** only the app's payload and, on failure, the error code with its hint.

## Security boundaries

- Keep credentials out of git and logs; only `.env.example` placeholders are committed.
- The credential file and the session cache stay mode `0600` outside the repo.
- Error codes come from the app's source or the server's own list. Upstream messages, URLs and
  credentials are never forwarded.
- `MANAWG_BASE_URL` and `MANAWG_SUPABASE_URL` must use `https` unless they point at this machine
  or a private network.

Report vulnerabilities privately, see [SECURITY.md](../SECURITY.md), which also describes the
threat model.
