<p align="center">
  <a href="https://manawg.com/en/ai-assistant"><img src="docs/cover.webp" alt="ManaWG MCP: your shared flat, for your AI assistant. A white engraving of a messenger with doves that carry letters, on green."></a>
</p>

<h1 align="center">ManaWG MCP server</h1>

<p align="center">
  Connect Claude, ChatGPT or another AI assistant to your shared flat.<br>
  It adds the expense, checks the cleaning rota and fills the shopping list while you just say what happened.
</p>

<p align="center">
  <a href="#connect-your-assistant"><strong>Connect</strong></a> ·
  <a href="#what-you-can-ask">What you can ask</a> ·
  <a href="docs/tools.md">All tools</a> ·
  <a href="#safety">Safety</a> ·
  <a href="#self-host">Self-host</a>
</p>

<p align="center">
  <a href="https://github.com/Abuarchiv/manawg-mcp/actions/workflows/ci.yml"><img src="https://github.com/Abuarchiv/manawg-mcp/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/Abuarchiv/manawg-mcp/releases/latest"><img src="https://img.shields.io/github/v/release/Abuarchiv/manawg-mcp?label=release" alt="Latest release"></a>
  <a href="https://registry.modelcontextprotocol.io/v0/servers?search=com.manawg/mcp"><img src="https://img.shields.io/badge/MCP_Registry-com.manawg%2Fmcp-black" alt="MCP Registry: com.manawg/mcp"></a>
  <a href="https://glama.ai/mcp/servers/Abuarchiv/manawg-mcp"><img src="https://glama.ai/mcp/servers/Abuarchiv/manawg-mcp/badges/score.svg" alt="Glama score"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue.svg" alt="License: Apache-2.0"></a>
</p>

[ManaWG](https://github.com/Abuarchiv/manawg) is a free, open-source app for shared flats:
expenses, cleaning rota, shopping list, supplies, calendar, noticeboard and chat. This server lets
an AI assistant work in your flat under your account.

## What you can ask

| You say | The assistant |
| --- | --- |
| *"What is due in the flat this week?"* | reads the cleaning rota and the calendar |
| *"I paid 42.80 € for groceries. Split it between everyone except Jonas."* | adds the expense and works out the shares to the cent |
| *"What do I owe, and who still owes me?"* | lists your debts in both directions, as the app would settle them |
| *"Put oat milk and dish soap on the shopping list."* | adds both items |
| *"I'm away from the 12th to the 19th."* | records your absence, so the cleaning rota skips you; chores that are already yours can be handed over |
| *"Remind Jonas of what he owes me."* | asks you to confirm, then sends the reminder |

Four ready-made prompts cover the common jobs: `daily_brief`, `shopping_run`, `payment_reminder`
(writes a draft, sends nothing) and `settlement_plan`.

## Connect your assistant

The hosted server is free. There is nothing to install and no key to copy:

```text
https://mcp.manawg.com/mcp
```

1. Add this address to your assistant, as shown below.
2. Your browser opens. Sign in to ManaWG and allow access.
3. Ask: *"What is due in my flat this week?"*

You need a ManaWG account with a flat. Create both for free at
[app.manawg.com](https://app.manawg.com).

### Claude Code

```bash
claude mcp add --transport http manawg https://mcp.manawg.com/mcp
claude mcp login manawg
```

### Claude on the web and desktop

Open [Customize → Connectors](https://claude.ai/customize/connectors), choose **Add**, then **Add
custom connector**. Paste the address, pick **OAuth** as the sign-in method and choose **Add**. If you
are not asked to sign in, choose **Connect**. In a chat, turn ManaWG on under **+ → Connectors**.

On Team and Enterprise plans, an owner adds the connector for the organization first, then each
member connects.

### ChatGPT

Open [Plugins](https://chatgpt.com/plugins), choose **+**, then **Add custom MCP server**. Paste the
address as the server URL, pick **OAuth** and choose **Create as a plugin**. OpenAI
[offers this](https://help.openai.com/en/articles/12584461) on Business, Enterprise and Edu plans.

### Codex

```bash
codex mcp add manawg --url https://mcp.manawg.com/mcp
```

### VS Code

```bash
code --add-mcp '{"name":"manawg","type":"http","url":"https://mcp.manawg.com/mcp"}'
```

### Cursor

Add the server to `~/.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "manawg": { "url": "https://mcp.manawg.com/mcp" }
  }
}
```

### Any other client

Add a remote server with the transport *streamable HTTP* and the address above. The client must
support OAuth sign-in.

## What it covers

| Area | The assistant can |
| --- | --- |
| [Flat and members](docs/tools.md#overview-overview) | read balances and recent activity, create a flat, invite flatmates, export the data |
| [Money](docs/tools.md#money-money) | add and edit expenses, settle up, record cash payments, import from other apps |
| [Fixed costs](docs/tools.md#recurring-costs-recurring) | manage rent, internet and other recurring bills |
| [Shopping](docs/tools.md#shopping-list-shopping) and [supplies](docs/tools.md#supplies-supplies) | fill and tick off the list, track what runs low |
| [Chores](docs/tools.md#chores-chores) | see whose turn it is, mark chores done, skip or reassign them |
| [Noticeboard](docs/tools.md#noticeboard-posts) and [chat](docs/tools.md#chat-chat) | read and write posts, comments and messages |
| [Calendar](docs/tools.md#calendar-calendar) | plan events and absences |

The full list of 90 tools is in [docs/tools.md](docs/tools.md).

## Safety

- **Your rights, nothing more.** The assistant acts as you and sees only the flats you are in.
- **It asks before the risky steps.** Deleting something, revoking access, moving someone out, and
  sending a reminder, an invite email or a shopping-trip notice need your confirmation (21 tools). If
  your assistant cannot show the question, the step is refused and you do it in the app. If you set
  the assistant to approve everything, it approves these too.
- **It never moves money.** Settling up only records what you have paid each other.
- **Some things stay in the app.** The assistant cannot delete a flat, hand over the admin role or
  change your account and sign-in.
- **You can disconnect it any time** in the app under *Settings → Access*.

The hosted server stores no flat data and no password. What it defends against, and what it cannot,
is written down in the [threat model](SECURITY.md#threat-model).

## How it works

```mermaid
flowchart LR
    A[Your assistant] -->|MCP| B[mcp.manawg.com]
    B -->|app API, as you| C[app.manawg.com]
    A -.->|sign in once, OAuth| D[Supabase Auth]
```

- **One tool, one route.** Every tool calls exactly one route of the app's API, and the app checks
  your membership as it does for your phone.
- **Retries do not book twice.** After a lost connection, the server resends a write only where the
  app recognises the repeat.
- **Edits can detect conflicts.** An edit can carry the version the assistant last read. If a
  flatmate changed the item since, the edit fails instead of overwriting it.
- **Current protocol.** MCP 2026-07-28 over streamable HTTP and stdio; clients on 2025-11-25 keep
  working.

## Self-host

You only need this if you run [your own ManaWG](https://github.com/Abuarchiv/manawg#self-hosting) or
want the server on your own machine.

| You want | Run it as | Sign-in |
| --- | --- | --- |
| An assistant on your own computer | local process (stdio) | one account, from a file on your machine |
| A private endpoint for your own agents | HTTP server with an API key | one account, from a file on the server |
| A server for everyone on your instance | HTTP server with OAuth | each person in the browser |

The first case with Docker and Claude Code:

```bash
mkdir -p ~/.config/manawg-mcp
curl -fsSL https://raw.githubusercontent.com/Abuarchiv/manawg-mcp/v1.0.0/.env.example \
  -o ~/.config/manawg-mcp/env
chmod 600 ~/.config/manawg-mcp/env
# Now fill in the address of your instance, its Supabase URL and key, and your account.

claude mcp add manawg -- docker run -i --rm \
  --env-file "$HOME/.config/manawg-mcp/env" -e MANAWG_TRANSPORT=stdio \
  -v manawg-mcp-data:/data ghcr.io/abuarchiv/manawg-mcp:1.0.0
```

The settings file and the image are from the same
[release](https://github.com/Abuarchiv/manawg-mcp/releases). To update, run
`claude mcp remove manawg` and add the server again with the new version.

If your ManaWG runs from its Docker Compose file, its sign-in service is not public. Read
[session mode](docs/self-hosting.md#session-mode) first; it says which address and key to use.

The [self-hosting guide](docs/self-hosting.md) covers the other two, every setting, and running from
source without Docker.

## Development

You need Node.js 24 and pnpm 9. No account and no credentials.

```bash
git clone https://github.com/Abuarchiv/manawg-mcp.git && cd manawg-mcp
corepack enable
pnpm install
pnpm test
```

| Command | What it does |
| --- | --- |
| `pnpm test` | runs the real server against a stand-in for the app that enforces the app's rules |
| `pnpm lint`, `pnpm typecheck` | Biome and TypeScript |
| `pnpm build` | compiles to `dist/` |
| `pnpm smoke` | starts the built server and the live check with placeholder settings; build first |
| `pnpm live-check` | read-only calls to a real instance; needs credentials |

The tool tables in [docs/tools.md](docs/tools.md) are generated from the code, and a test fails when
a route of the app has neither a tool nor a stated reason to be left out.

## Contributing

Issues and pull requests are welcome; [CONTRIBUTING.md](CONTRIBUTING.md) has the rules for tools and
descriptions. Problems with the app itself belong in the
[app repository](https://github.com/Abuarchiv/manawg/issues/new/choose). Please report security
problems [privately](SECURITY.md). Releases are described in the [changelog](CHANGELOG.md).

## License

[Apache License 2.0](LICENSE). The licence does not cover the name ManaWG or its logo.
