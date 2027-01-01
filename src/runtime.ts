import type { McpServerFactory } from '@modelcontextprotocol/server';
import { bearerCredentials, createManaWgClient, sessionCredentials } from './app/client.js';
import { describeFailure } from './app/errors.js';
import { configureReports } from './app/reporting.js';
import { supabaseTokenVerifier } from './auth/oauth.js';
import { createSessionController } from './auth/session.js';
import type { AppConfig } from './config.js';
import type { HttpAuth, HttpHandlerOptions } from './http/handler.js';
import { buildServer } from './server/build.js';

/**
 * One MCP server per serving unit. In session mode every instance shares the server's own
 * signed-in account; in OAuth mode each request acts for the user whose token it carries.
 */
export function serverFactory(
  config: AppConfig,
  fetchImpl: typeof fetch = fetch,
): McpServerFactory {
  configureReports(config.sentryDsn, { transport: config.transport, auth: config.auth.mode });
  const options = { allowDestructive: config.allowDestructive, toolsets: config.toolsets };
  if (config.auth.mode === 'session') {
    const client = createManaWgClient(
      config,
      fetchImpl,
      sessionCredentials(createSessionController(config.auth, fetchImpl, config.timeoutMs)),
    );
    return () => buildServer(client, options);
  }
  return ({ authInfo }) => {
    if (!authInfo) {
      // The bearer gate runs before any server is built; reaching this is a wiring bug.
      throw new Error('oauth request without verified token');
    }
    const client = createManaWgClient(
      config,
      fetchImpl,
      bearerCredentials(
        authInfo.token,
        typeof authInfo.extra?.sub === 'string' ? authInfo.extra.sub : undefined,
      ),
    );
    return buildServer(client, options);
  };
}

function httpAuth(config: AppConfig): HttpAuth {
  if (config.auth.mode === 'oauth') {
    return { kind: 'oauth', oauth: config.auth, verifier: supabaseTokenVerifier(config.auth) };
  }
  return config.http.apiKey ? { kind: 'api-key', apiKey: config.http.apiKey } : { kind: 'open' };
}

export function httpHandlerOptions(config: AppConfig): HttpHandlerOptions {
  return {
    path: config.http.path,
    auth: httpAuth(config),
    cors: config.http.cors,
    createServer: serverFactory(config),
    onServerError: (error) => console.error(describeFailure('http', error)),
  };
}
