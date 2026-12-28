# Contributing to manawg-mcp

Thanks for helping. This repository is the MCP server only. Problems with the app itself belong in
the [app repository](https://github.com/Abuarchiv/manawg/issues/new/choose).

## Before you start

- **Small fixes** (a wrong schema, a broken tool, a typo): open a pull request directly.
- **New tools or larger changes:** open an issue first and agree on the approach.
- **Security problems:** see [SECURITY.md](SECURITY.md), never a public issue.

By participating you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).

## Run it locally

You need Node.js 24 and pnpm 9.

```sh
git clone https://github.com/<you>/manawg-mcp.git   # your fork
cd manawg-mcp
corepack enable
pnpm install
pnpm build
```

Tests, lint, typecheck and `pnpm smoke` need no credentials. Smoke starts the built server with
placeholder configuration only, ignores your shell environment and env file, and checks the
advertised tools, resources and prompts against the registries in `dist/`. Run `pnpm build`
first. `pnpm live-check` talks to a real ManaWG
instance and needs the env file described in the
[self-hosting guide](docs/self-hosting.md#local-setup).

## Rules for changes

- **Follow the app's API.** A tool calls exactly one app route with the body the route accepts.
  When the app changes, regenerate `src/app/contract.json` with
  `node scripts/app-contract.mjs <path-to-manawg-app>` and update the affected tools with it.
  A weekly workflow runs the same script with `--check` against the app's `main` and fails when
  the file is out of date.
- **Name and describe tools the same way.** Names are `noun_verb` (`expense_create`,
  `chore_list`); one tool per app route. A description says what the tool does, when to use it
  instead of its sibling, and what it changes or notifies, in at most about 350 characters, with
  no error catalogue and no list of returned fields. Set `effect` when the HTTP method does not say
  what the call does (a `POST` that updates or deletes); the annotations follow from it.
- **Ask before what cannot be undone.** A tool that deletes, voids or revokes access, or whose
  purpose is to push or email someone (a reminder, an invitation), gets a `confirm` question; the
  server asks the user through the client before it runs.
- **Keep the docs generated.** The tool tables in [docs/tools.md](docs/tools.md) come from the
  code: after changing a tool, run `pnpm test -u` and commit the updated file.
- **No upstream text in errors.** A failure maps to an error code the app's source contains
  (`src/app/contract.json`) or one the server raises itself (`src/app/errors.ts`), or to a
  status-derived code such as `upstream_http_<status>`. Nothing else from an error body is passed on.
- **Changelog.** Note user-visible changes under the unreleased version in
  [CHANGELOG.md](CHANGELOG.md).

## Before you open the pull request

```sh
pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm smoke
```

Describe what changed and why, and link the issue if there is one. Keep a pull request to one
topic.

## Releasing (maintainers)

1. Move the `Unreleased` entries in [CHANGELOG.md](CHANGELOG.md) under a `## X.Y.Z (date)` heading
   and set the same version in `package.json` and `server.json`. For a new minor version, also
   update the image tag and the `.env.example` address in
   [docs/self-hosting.md](docs/self-hosting.md#docker) once the image is published.
2. Push the tag `vX.Y.Z`. The release workflow refuses a tag that disagrees with those files or
   has no changelog section or is not on `main`, runs lint, typecheck, tests, build and smoke,
   then publishes the multi-arch image to GHCR with a provenance attestation and creates the
   GitHub Release with the changelog section as notes.
   A prerelease tag (`vX.Y.Z-rc.1`) does not move the `latest` image tag and is marked as a
   prerelease.
3. A final job publishes `server.json` to the MCP Registry. It signs in with the Ed25519 key kept as
   the `MCP_PRIVATE_KEY` secret of the `mcp-registry` environment; the registry checks it against the
   public key at `https://manawg.com/.well-known/mcp-registry-auth`, served by
   [manawg-landing](https://github.com/Abuarchiv/manawg-landing). A new key means replacing both.
   Prereleases are not published there.

## Licence

By contributing you agree that your contribution is licensed under the
[Apache License 2.0](LICENSE), like the rest of the repository.
