<p align="center">
  <a href="https://manawg.com/en/ai-assistant"><img src="docs/cover.webp" alt="ManaWG MCP: your shared flat, for your AI assistant. A white engraving of a messenger with doves that carry letters, on green."></a>
</p>

<h1 align="center">ManaWG MCP server</h1>

<p align="center">
  Connect Claude, ChatGPT or another AI assistant to your shared flat.<br>
  It adds expenses, checks the cleaning rota and fills the shopping list.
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

[ManaWG](https://github.com/Abuarchiv/manawg) is a free, open-source app for shared flats. This server
lets an AI assistant use it with your account.

## What you can ask

<p align="center">
  <img src="docs/example.webp" alt="You tell your assistant: I paid €42.80 for groceries. Split it between everyone except Mika. The app then shows the expense, split between you, Lina and Lea at €14.27, €14.26 and €14.27.">
</p>

- *"What is due in the flat this week?"*
- *"What do I owe, and who still owes me?"*
- *"Put oat milk and dish soap on the shopping list."*
- *"I'm away from the 12th to the 19th."*
- *"Remind Lea to pay me back."*

It covers [money](docs/tools.md#money-money), [fixed costs](docs/tools.md#recurring-costs-recurring),
[chores](docs/tools.md#chores-chores), [shopping](docs/tools.md#shopping-list-shopping),
[supplies](docs/tools.md#supplies-supplies), [calendar](docs/tools.md#calendar-calendar),
[noticeboard](docs/tools.md#noticeboard-posts) and [chat](docs/tools.md#chat-chat).
The full list of 90 tools is in [docs/tools.md](docs/tools.md).

## Connect your assistant

You need a free account and a flat on [app.manawg.com](https://app.manawg.com). Add this address to
your assistant and sign in when the browser opens:

```text
https://mcp.manawg.com/mcp
```

<details>
<summary><strong>Claude</strong> on the web and desktop</summary>

1. Open [Customize → Connectors](https://claude.ai/customize/connectors), choose **Add**, then **Add
   custom connector**.
2. Paste the address, pick **OAuth** as the sign-in method and choose **Add**. If you are not asked to
   sign in, choose **Connect**.
3. In a chat, turn ManaWG on under **+ → Connectors**.

On Team and Enterprise plans, an owner adds the connector for the organization first, then each
member connects.

</details>

<details>
<summary><strong>Claude Code</strong></summary>

```bash
claude mcp add --transport http manawg https://mcp.manawg.com/mcp
claude mcp login manawg
```

</details>

<details>
<summary><strong>ChatGPT</strong> (Business, Enterprise and Edu plans)</summary>

1. Open [Plugins](https://chatgpt.com/plugins), choose **+**, then **Add custom MCP server**.
2. Paste the address as the server URL, pick **OAuth** and choose **Create as a plugin**.

OpenAI describes the feature [in its help center](https://help.openai.com/en/articles/12584461).

</details>

<details>
<summary><strong>Codex</strong></summary>

```bash
codex mcp add manawg --url https://mcp.manawg.com/mcp
```

</details>

<details>
<summary><strong>Cursor</strong></summary>

[Add ManaWG to Cursor](https://cursor.com/install-mcp?name=manawg&config=eyJ1cmwiOiJodHRwczovL21jcC5tYW5hd2cuY29tL21jcCJ9)
with one click, or put it in `~/.cursor/mcp.json` yourself:

```json
{
  "mcpServers": {
    "manawg": { "url": "https://mcp.manawg.com/mcp" }
  }
}
```

</details>

<details>
<summary><strong>VS Code</strong></summary>

[Add ManaWG to VS Code](https://vscode.dev/redirect/mcp/install?name=manawg&config=%7B%22type%22%3A%22http%22%2C%22url%22%3A%22https%3A%2F%2Fmcp.manawg.com%2Fmcp%22%7D)
with one click, or use the terminal:

```bash
code --add-mcp '{"name":"manawg","type":"http","url":"https://mcp.manawg.com/mcp"}'
```

</details>

<details>
<summary><strong>Any other client</strong></summary>

Add a remote server with the transport *streamable HTTP* and the address above. The client must
support OAuth sign-in.

</details>

## Safety

- The assistant acts as you and sees only your flats.
- It asks before it deletes something, revokes access, moves someone out or sends a reminder, an
  invitation or a shopping-trip notice (21 tools). If your assistant cannot show the question, nothing happens. If you let it
  approve everything, it approves these too.
- It never moves money. Settling up only records what you paid each other.
- It never converts currencies. Each flat has one for new entries, and older entries keep theirs.
- It cannot delete a flat, hand over the admin role or change your sign-in.
- The hosted server stores no flat data and no password.
- You can disconnect it in the app under *Settings → Access*.

More in the [threat model](SECURITY.md#threat-model).

## Self-host

Only needed for [your own ManaWG](https://github.com/Abuarchiv/manawg#self-hosting) or if you want the
server on your own machine. It runs from Docker or from source, over stdio or HTTP. The
[self-hosting guide](docs/self-hosting.md) has the commands.

## Development

You need Node.js 24 and pnpm 9, but no account.

```bash
git clone https://github.com/Abuarchiv/manawg-mcp.git && cd manawg-mcp
corepack enable
pnpm install
pnpm test
```

Read [CONTRIBUTING.md](CONTRIBUTING.md) before you open a pull request. Report security problems
[in private](SECURITY.md) and problems with the app in the
[app repository](https://github.com/Abuarchiv/manawg/issues/new/choose).

## License

[Apache-2.0](LICENSE). It does not cover the name ManaWG or its logo.
