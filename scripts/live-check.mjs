#!/usr/bin/env node
// Read-only connectivity check against a real ManaWG deployment.
// Prints status only, never credential, token or share-code values. Reads the env file given by
// MANAWG_ENV_FILE, default ~/.config/manawg-mcp/env; variables already set in the shell win.

import { homedir } from 'node:os';
import { join } from 'node:path';
import { createManaWgClient, sessionCredentials } from '../dist/app/client.js';
import { ManaWgError } from '../dist/app/errors.js';
import { createSessionController } from '../dist/auth/session.js';
import { loadConfig } from '../dist/config.js';

function describe(error) {
  if (error instanceof ManaWgError) {
    return `code=${error.code} status=${error.status}`;
  }
  if (error instanceof Error) {
    return `unexpected=${error.name}`;
  }
  return 'unexpected=unknown';
}

const envPath = process.env.MANAWG_ENV_FILE || join(homedir(), '.config', 'manawg-mcp', 'env');
let loaded = true;
try {
  process.loadEnvFile(envPath);
} catch (error) {
  if (error.code !== 'ENOENT') {
    throw error;
  }
  loaded = false;
}

let config;
try {
  config = loadConfig(process.env);
} catch (error) {
  console.error(`config_error: ${error instanceof Error ? error.message : 'unknown'}`);
  process.exit(1);
}

if (config.auth.mode !== 'session') {
  console.error('config_error: live-check signs in itself; run it with MANAWG_AUTH=session');
  process.exit(1);
}

console.log(`env_file: ${loaded ? 'loaded' : 'missing'}`);
console.log(`base_url: ${new URL(config.baseUrl).host}`);
console.log(`wg_code: ${config.defaultWgCode ? 'configured' : 'only flat of the account'}`);
console.log(`auth_mode: ${config.auth.bootstrapRefreshToken ? 'refresh_token' : 'password'}`);
console.log(
  `confirmation: ${config.allowDestructive ? 'skipped (MANAWG_ALLOW_DESTRUCTIVE)' : 'asked through the client'}`,
);

const auth = createSessionController(config.auth);
const client = createManaWgClient(config, fetch, sessionCredentials(auth));

async function reach(url, { headers, expectJson = false } = {}) {
  const response = await fetch(url, {
    headers,
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
  });
  if (response.status >= 400 || (expectJson && !response.ok)) {
    throw new ManaWgError(`upstream_http_${response.status}`, response.status);
  }
  if (expectJson) {
    const body = await response.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new ManaWgError('invalid_response', response.status);
    }
  }
}

const probes = [
  ['app_reachable', () => reach(config.baseUrl)],
  [
    'supabase_reachable',
    () =>
      reach(`${config.auth.url}/auth/v1/health`, {
        headers: { apikey: config.auth.publishableKey },
        expectJson: true,
      }),
  ],
  ['session', () => auth.cookieHeader()],
  ['flat_list', () => client.call({ path: ['mine'], scope: 'account' })],
  ['flat_get', () => client.call({ path: [] })],
  ['dashboard', () => client.call({ path: ['dashboard'] })],
  ['shopping', () => client.call({ path: ['shopping'] })],
  ['expenses', () => client.call({ path: ['expenses'] })],
  ['members', () => client.call({ path: ['members'], query: { limit: 5, offset: 0 } })],
  ['chat_list', () => client.call({ path: ['chat', 'messages'], query: { limit: 5 } })],
  ['chores', () => client.call({ path: ['chores'] })],
  ['inventory', () => client.call({ path: ['inventory'] })],
  ['events', () => client.call({ path: ['events'] })],
  ['notes', () => client.call({ path: ['announcements'] })],
  ['recurring', () => client.call({ path: ['recurring-expenses'] })],
];

let failed = false;
for (const [name, run] of probes) {
  try {
    await run();
    console.log(`${name}: ok`);
  } catch (error) {
    failed = true;
    console.error(`${name}: failed ${describe(error)}`);
    if (
      name === 'session' ||
      (error instanceof ManaWgError && ['auth_failed', 'auth_required'].includes(error.code))
    ) {
      console.error('Skipping remaining probes because sign-in failed.');
      break;
    }
  }
}

console.log(failed ? 'live_check: FAILED' : 'live_check: OK');
process.exit(failed ? 1 : 0);
