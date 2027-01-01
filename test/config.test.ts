import { expect, it } from 'vitest';
import type { ManaWgClient } from '../src/app/client.js';
import { loadConfig } from '../src/config.js';
import { buildServer } from '../src/server/build.js';
import { PROMPT_DEFS } from '../src/server/prompts.js';
import { selectTools, TOOL_DEFS } from '../src/tools/index.js';
import { connectClient } from './helpers/app.js';

function validEnv(): NodeJS.ProcessEnv {
  return {
    MANAWG_BASE_URL: 'https://example.test/',
    MANAWG_WG_CODE: 'k7q2m9xd',
    MANAWG_SUPABASE_URL: 'https://project.supabase.co/',
    MANAWG_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_key_abc',
    MANAWG_EMAIL: 'member@example.test',
    MANAWG_PASSWORD: 'correct horse battery',
  };
}

function thrownMessage(action: () => unknown): string {
  try {
    action();
  } catch (error) {
    if (error instanceof Error) {
      return error.message;
    }
    throw error;
  }
  throw new Error('Expected action to throw');
}

it('rejects missing required credentials without echoing their values', () => {
  const env = validEnv();
  env.MANAWG_SUPABASE_URL = undefined;
  const message = thrownMessage(() => loadConfig(env));

  expect(message).toContain('MANAWG_SUPABASE_URL');
  for (const value of [env.MANAWG_BASE_URL, env.MANAWG_PASSWORD]) {
    if (typeof value === 'string') {
      expect(message).not.toContain(value);
    }
  }
});

it('requires either a refresh token or an email/password pair', () => {
  const env = validEnv();
  env.MANAWG_EMAIL = undefined;
  env.MANAWG_PASSWORD = undefined;
  env.MANAWG_SUPABASE_REFRESH_TOKEN = undefined;
  const message = thrownMessage(() => loadConfig(env));

  expect(message).toContain('MANAWG_SUPABASE_REFRESH_TOKEN');
  expect(message).toContain('MANAWG_EMAIL');
  expect(message).toContain('MANAWG_PASSWORD');
});

it('keeps the spaces of a password and drops only the line end of an env file', () => {
  const config = loadConfig({ ...validEnv(), MANAWG_PASSWORD: ' secret 12 \r' });

  expect(config.auth).toMatchObject({ password: ' secret 12 ' });
});

it('prefers the refresh token over password sign-in when both are set', () => {
  const config = loadConfig({
    ...validEnv(),
    MANAWG_SUPABASE_REFRESH_TOKEN: 'refresh-token-value',
  });

  expect(config.auth).toMatchObject({
    mode: 'session',
    bootstrapRefreshToken: 'refresh-token-value',
  });
  expect(config.auth).not.toHaveProperty('email');
  expect(config.auth).not.toHaveProperty('password');
});

it('takes the default flat in any case and refuses a code the app never issues', () => {
  expect(loadConfig(validEnv()).defaultWgCode).toBe('K7Q2M9XD');
  expect(loadConfig({ ...validEnv(), MANAWG_WG_CODE: '' }).defaultWgCode).toBeUndefined();
  expect(thrownMessage(() => loadConfig({ ...validEnv(), MANAWG_WG_CODE: 'WG123' }))).toContain(
    'MANAWG_WG_CODE',
  );
});

function oauthEnv(): NodeJS.ProcessEnv {
  return {
    MANAWG_BASE_URL: 'https://app.example.test',
    MANAWG_SUPABASE_URL: 'https://project.supabase.co',
    MANAWG_AUTH: 'oauth',
    MANAWG_TRANSPORT: 'http',
    MANAWG_HTTP_HOST: '0.0.0.0',
    MANAWG_PUBLIC_URL: 'https://mcp.example.test/mcp',
  };
}

it('derives the Supabase issuer, key set and metadata for the hosted OAuth mode', () => {
  const config = loadConfig(oauthEnv());

  expect(config.auth).toEqual({
    mode: 'oauth',
    supabaseUrl: 'https://project.supabase.co',
    issuer: 'https://project.supabase.co/auth/v1',
    jwksUrl: 'https://project.supabase.co/auth/v1/.well-known/jwks.json',
    metadataUrl: 'https://project.supabase.co/.well-known/oauth-authorization-server/auth/v1',
    resourceUrl: new URL('https://mcp.example.test/mcp'),
  });
  expect(config.defaultWgCode).toBeUndefined();
});

it.each([
  [{ MANAWG_TRANSPORT: 'stdio' }, 'MANAWG_TRANSPORT=http'],
  [{ MANAWG_PUBLIC_URL: undefined }, 'MANAWG_PUBLIC_URL'],
  [{ MANAWG_PUBLIC_URL: 'http://mcp.example.test/mcp' }, 'https'],
  [{ MANAWG_HTTP_API_KEY: 'k'.repeat(32) }, 'exclude each other'],
  [{ MANAWG_AUTH: 'magic' }, 'MANAWG_AUTH'],
  [{ MANAWG_PUBLIC_URL: 'https://mcp.example.test' }, 'MCP path /mcp'],
  [{ MANAWG_WG_CODE: 'K7Q2M9XD' }, 'every user has own flats'],
])('refuses an incomplete OAuth setup: %o', (overrides, expected) => {
  expect(thrownMessage(() => loadConfig({ ...oauthEnv(), ...overrides }))).toContain(expected);
});

it.each([
  ['1', true],
  ['true', true],
  ['YES', true],
  ['on', true],
  ['0', false],
  ['false', false],
  ['', false],
])('parses MANAWG_ALLOW_DESTRUCTIVE=%j as %s', (value, expected) => {
  expect(loadConfig({ ...validEnv(), MANAWG_ALLOW_DESTRUCTIVE: value }).allowDestructive).toBe(
    expected,
  );
});

it('reads the http transport settings from the environment', () => {
  const config = loadConfig({
    ...validEnv(),
    MANAWG_TRANSPORT: 'HTTP',
    MANAWG_HTTP_HOST: ' 0.0.0.0 ',
    MANAWG_HTTP_PORT: ' 9090 ',
    MANAWG_HTTP_PATH: ' /mcp/v2 ',
    MANAWG_HTTP_API_KEY: 'k'.repeat(32),
  });

  expect(config.transport).toBe('http');
  expect(config.http).toEqual({
    host: '0.0.0.0',
    port: 9090,
    path: '/mcp/v2',
    apiKey: 'k'.repeat(32),
    cors: false,
    drainMs: 5000,
  });
});

it('requires an API key when HTTP binds outside loopback', () => {
  const message = thrownMessage(() =>
    loadConfig({
      ...validEnv(),
      MANAWG_TRANSPORT: 'http',
      MANAWG_HTTP_HOST: '0.0.0.0',
    }),
  );

  expect(message).toContain('MANAWG_HTTP_API_KEY');
});

it.each(['127.0.0.1', '127.0.0.2', '::1', 'localhost'])(
  'allows a keyless HTTP bind on loopback host %s',
  (host) => {
    const config = loadConfig({
      ...validEnv(),
      MANAWG_TRANSPORT: 'http',
      MANAWG_HTTP_HOST: host,
    });

    expect(config.http.apiKey).toBeUndefined();
  },
);

it('does not require an HTTP API key when stdio is selected', () => {
  const config = loadConfig({ ...validEnv(), MANAWG_HTTP_HOST: '0.0.0.0' });

  expect(config.transport).toBe('stdio');
  expect(config.http.apiKey).toBeUndefined();
});

it('rejects an unknown transport name', () => {
  expect(thrownMessage(() => loadConfig({ ...validEnv(), MANAWG_TRANSPORT: 'grpc' }))).toContain(
    'MANAWG_TRANSPORT',
  );
});

it.each([
  ['MANAWG_HTTP_PORT', '0'],
  ['MANAWG_HTTP_PORT', 'not-a-port'],
  ['MANAWG_HTTP_PORT', '70000'],
  ['MANAWG_HTTP_PORT', 'NaN'],
  ['MANAWG_HTTP_PATH', 'mcp'],
  ['MANAWG_HTTP_PATH', '/mcp/'],
  ['MANAWG_HTTP_HOST', '0.0.0.0/mcp'],
  ['MANAWG_HTTP_API_KEY', 'short'],
  ['MANAWG_DRAIN_MS', '-1'],
  ['MANAWG_DRAIN_MS', '5000.5'],
  ['MANAWG_DRAIN_MS', '70000'],
  ['MANAWG_DRAIN_MS', 'NaN'],
])('rejects %s=%s', (name, value) => {
  const message = thrownMessage(() => loadConfig({ ...validEnv(), [name]: value }));

  expect(message).toContain(name);
  expect(message).not.toContain(value);
});

it('talks plain http to the app only inside this machine or a private network', () => {
  for (const url of [
    'http://localhost:3000',
    'http://app:3000',
    'http://10.0.0.5',
    'http://[fd00::1]',
  ]) {
    expect(loadConfig({ ...validEnv(), MANAWG_BASE_URL: url }).baseUrl).toBe(url);
  }
  expect(
    thrownMessage(() => loadConfig({ ...validEnv(), MANAWG_BASE_URL: 'http://manawg.example' })),
  ).toContain('MANAWG_BASE_URL must use https');
  expect(
    thrownMessage(() => loadConfig({ ...validEnv(), MANAWG_SUPABASE_URL: 'http://8.8.8.8' })),
  ).toContain('MANAWG_SUPABASE_URL must use https');
});

it('narrows the tool list to MANAWG_TOOLSETS and keeps overview', () => {
  expect(loadConfig(validEnv()).toolsets).toBeUndefined();
  expect(loadConfig({ ...validEnv(), MANAWG_TOOLSETS: 'all' }).toolsets).toBeUndefined();

  const toolsets = loadConfig({
    ...validEnv(),
    MANAWG_TOOLSETS: ' Money, shopping,money ',
  }).toolsets;
  expect(toolsets).toEqual(['money', 'shopping']);
  const names = selectTools(TOOL_DEFS, toolsets).map((tool) => tool.name);
  expect(names).toContain('flat_get');
  expect(names).toContain('expense_create');
  expect(names).toContain('shopping_add');
  expect(names).not.toContain('chat_send');

  expect(
    thrownMessage(() => loadConfig({ ...validEnv(), MANAWG_TOOLSETS: 'money,pets' })),
  ).toContain('unknown toolsets: pets');
  expect(thrownMessage(() => loadConfig({ ...validEnv(), MANAWG_TOOLSETS: ',' }))).toContain(
    'names no toolset',
  );
});

it('offers only the prompts whose tools are registered', async () => {
  const unusedClient: ManaWgClient = {
    call: () => Promise.reject(new Error('prompts never call the app')),
  };
  const server = buildServer(unusedClient, { toolsets: ['money'] });
  const client = await connectClient(server, 'prompts');

  const { prompts } = await client.listPrompts();
  expect(prompts.map((prompt) => prompt.name).sort()).toEqual([
    'payment_reminder',
    'settlement_plan',
  ]);

  const reminder = await client.getPrompt({ name: 'payment_reminder', arguments: { tone: 'dry' } });
  expect(JSON.stringify(reminder.messages)).toContain('Tone: dry.');

  await client.close();
  await server.close();
});

// A prompt is offered when its declared toolsets are registered; a tool it names outside them
// would send the agent to a tool that may not exist.
it.each(PROMPT_DEFS)('names only tools of its own toolsets in $name', (prompt) => {
  const named = new Set(prompt.render({}).match(/\b[a-z]+(?:_[a-z]+)+\b/g));
  const toolsets = new Map(TOOL_DEFS.map((tool) => [tool.name, tool.toolset]));

  for (const name of named) {
    expect(toolsets.has(name), name).toBe(true);
    expect(['overview', ...prompt.toolsets], name).toContain(toolsets.get(name));
  }
});

it.each([{}, { toolsets: ['shopping'] as const }, { toolsets: ['money'] as const }])(
  'names only registered tools in the server instructions (%j)',
  async (options) => {
    const unusedClient: ManaWgClient = {
      call: () => Promise.reject(new Error('discovery never calls the app')),
    };
    const server = buildServer(unusedClient, options);
    const client = await connectClient(server, 'instructions');

    const listed = new Set((await client.listTools()).tools.map((tool) => tool.name));
    const instructions = client.getInstructions() ?? '';
    const named = TOOL_DEFS.map((tool) => tool.name).filter((name) =>
      new RegExp(`\\b${name}\\b`).test(instructions),
    );

    expect(instructions).toContain('flat_get');
    expect(named.filter((name) => !listed.has(name))).toEqual([]);

    await client.close();
    await server.close();
  },
);

it('refuses a broken Sentry DSN without echoing it', () => {
  const dsn = 'https://key@o1.ingest.example.test/42';
  expect(loadConfig({ ...validEnv(), MANAWG_SENTRY_DSN: dsn }).sentryDsn).toBe(dsn);
  expect(loadConfig({ ...validEnv(), MANAWG_SENTRY_DSN: ' ' }).sentryDsn).toBeUndefined();
  const message = thrownMessage(() => loadConfig({ ...validEnv(), MANAWG_SENTRY_DSN: 'sntrys_x' }));
  expect(message).toBe('MANAWG_SENTRY_DSN must be a Sentry DSN');
});
