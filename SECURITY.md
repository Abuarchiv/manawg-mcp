# Security policy

## Reporting a vulnerability

Please do not open a public issue. Report privately through
[GitHub's private vulnerability reporting](https://github.com/Abuarchiv/manawg-mcp/security/advisories/new)
or write to info@manawg.com. Include what is affected, how to reproduce it and what an attacker
could do with it.

ManaWG is maintained by one person. You can expect an acknowledgement within 7 days and a first
assessment within 14 days.

## Scope

- This repository: the MCP server, its HTTP transport and OAuth mode, and the container image
  `ghcr.io/abuarchiv/manawg-mcp`.
- The hosted server at `https://mcp.manawg.com/mcp`, for example a token accepted that should not
  be, or one user's data reaching another.
- The app and its API are covered by the
  [app repository's policy](https://github.com/Abuarchiv/manawg/blob/main/SECURITY.md).
- Not in scope: denial of service through traffic volume, and problems that need an attacker who
  already holds the credential file or the HTTP API key.

## Threat model

What the server is built to withstand, and what it leaves to others:

- **Another user's data.** In OAuth mode every request carries the user's own token, verified
  against the project's keys and required to carry a `client_id`; the app applies its member checks
  to every call. In session mode the server acts as one account, so whoever can reach it acts as
  that account: keep it on stdio or loopback, or put an API key in front.
- **A foreign web page.** Without CORS a request from a foreign `Origin` is refused, and a keyless
  server on loopback also checks `Host`, so a page in the user's browser cannot use a local server.
- **Leaking secrets to the model.** Errors carry only a code; upstream messages, URLs, tokens and
  cookies never reach a tool result. Invite and calendar feed URLs are returned to the user's agent
  with the instruction to show them to the user only.
- **Prompt injection through flatmates.** Names, posts, chat and descriptions are written by other
  people. The server tells the agent to treat them as data, and the actions that delete, revoke
  access, move someone out or send a reminder, invitation or shopping-trip push ask the user first,
  through the client. A client set to approve every call
  removes that second line of defence.
- **Writes booked twice or lost.** Every write carries an idempotency key. After an unclear failure
  only deletes and the routes that replay a repeated key are retried, and a write with an unknown
  outcome tells the agent to read before trying again.
- **Credentials at rest.** The session cache is written atomically with mode `0600` and is ignored
  when it belongs to another account or project. Upstream URLs must use `https` outside loopback
  and private networks.

Known deviations from the MCP authorization spec (audience binding and token passthrough) are
explained in the [self-hosting guide](docs/self-hosting.md#spec-conformance-and-known-limits).

## Supported versions

Only the latest release, the latest commit on `main` and the hosted server are supported.
