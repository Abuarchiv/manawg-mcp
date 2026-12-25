import { createHash, timingSafeEqual } from 'node:crypto';
import {
  createMcpHandler,
  hostHeaderValidationResponse,
  localhostAllowedHostnames,
  localhostAllowedOrigins,
  type McpServerFactory,
  type OAuthTokenVerifier,
  originValidationResponse,
  requireBearerAuth,
  validateOriginHeader,
} from '@modelcontextprotocol/server';
import { createDiscovery, protectedResourceMetadataUrl } from '../auth/oauth.js';
import type { OAuthConfig } from '../config.js';
import { serverVersion } from '../version.js';
import { JSON_CONTENT_TYPE, preflightResponse } from './cors.js';

/** How the MCP endpoint authenticates callers. */
export type HttpAuth =
  | { kind: 'open' }
  | { kind: 'api-key'; apiKey: string }
  | { kind: 'oauth'; oauth: OAuthConfig; verifier: OAuthTokenVerifier; fetchImpl?: typeof fetch };

export type HttpHandlerOptions = {
  path: string;
  auth: HttpAuth;
  cors?: boolean;
  /**
   * Accept only loopback Host (and, without CORS, Origin) values, so a web page cannot reach a
   * local server through DNS rebinding.
   */
  localOnly?: boolean;
  createServer: McpServerFactory;
  onServerError?: (error: Error) => void;
};

/** The whole HTTP surface as a web-standard handler: Node, Docker and Vercel share it. */
export type HttpHandler = {
  fetch: (request: Request) => Promise<Response>;
  setReady: (ready: boolean) => void;
  close: () => Promise<void>;
};

const CORS_ALLOW_METHODS = 'POST, OPTIONS';
/** The server sends no change notifications, so a listen stream only holds a connection open. */
const MAX_SUBSCRIPTIONS = 16;

function json(status: number, payload: unknown, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': JSON_CONTENT_TYPE, ...headers },
  });
}

function apiKeyMatches(header: string | null, apiKey: string): boolean {
  if (!header?.startsWith('Bearer ')) return false;
  const presented = createHash('sha256').update(header.slice('Bearer '.length)).digest();
  const expected = createHash('sha256').update(apiKey).digest();
  return timingSafeEqual(presented, expected);
}

/**
 * With a credential (API key, OAuth token) a foreign page has nothing to present, so any origin
 * may call. The keyless mode would hand the signed-in account to every page the user opens:
 * there, only a loopback origin (MCP Inspector on localhost) is echoed back.
 */
function allowedOrigin(request: Request, auth: HttpAuth): string | undefined {
  if (auth.kind !== 'open') return '*';
  const origin = request.headers.get('origin');
  return origin && validateOriginHeader(origin, localhostAllowedOrigins()).ok ? origin : undefined;
}

function withCors(response: Response, request: Request, auth: HttpAuth): Response {
  const headers = new Headers(response.headers);
  const origin = allowedOrigin(request, auth);
  if (origin) {
    headers.set('access-control-allow-origin', origin);
  }
  headers.set('access-control-expose-headers', 'www-authenticate');
  headers.append('vary', 'origin');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export function createHttpHandler(options: HttpHandlerOptions): HttpHandler {
  const handler = createMcpHandler(options.createServer, {
    legacy: 'stateless',
    onerror: options.onServerError,
    maxSubscriptions: MAX_SUBSCRIPTIONS,
  });
  const { auth } = options;
  const health = {
    status: 'ok',
    name: 'manawg-mcp',
    version: serverVersion(),
    transport: 'http',
    auth: auth.kind,
    mcpPath: options.path,
  };
  const discovery =
    auth.kind === 'oauth' ? createDiscovery(auth.oauth, auth.fetchImpl ?? fetch) : undefined;
  const bearerGate =
    auth.kind === 'oauth'
      ? requireBearerAuth({
          verifier: auth.verifier,
          resourceMetadataUrl: protectedResourceMetadataUrl(auth.oauth),
        })
      : undefined;
  let ready = true;

  async function serveMcp(request: Request): Promise<Response> {
    // Without CORS no browser page may call; with it, `withCors` decides which origins read the
    // answer. The keyless local mode also pins Host, against DNS rebinding.
    const rejected = options.localOnly
      ? (hostHeaderValidationResponse(request, localhostAllowedHostnames()) ??
        originValidationResponse(request, localhostAllowedOrigins()))
      : options.cors
        ? undefined
        : originValidationResponse(request, [new URL(request.url).hostname]);
    if (rejected) {
      return rejected;
    }
    if (request.method === 'OPTIONS') {
      return preflightResponse(request, CORS_ALLOW_METHODS);
    }
    if (
      auth.kind === 'api-key' &&
      !apiKeyMatches(request.headers.get('authorization'), auth.apiKey)
    ) {
      return json(
        401,
        { error: 'unauthorized' },
        {
          'www-authenticate': 'Bearer realm="manawg-mcp"',
        },
      );
    }
    if (bearerGate) {
      const verified = await bearerGate(request);
      if (verified instanceof Response) {
        return verified;
      }
      return handler.fetch(request, { authInfo: verified });
    }
    return handler.fetch(request);
  }

  async function route(request: Request): Promise<Response> {
    const pathname = new URL(request.url).pathname.replace(/\/+$/, '') || '/';
    if (pathname === '/health') {
      return json(200, health);
    }
    if (pathname === '/ready') {
      return json(ready ? 200 : 503, { ready });
    }
    if (pathname === options.path) {
      return serveMcp(request);
    }
    const document = await discovery?.(request, pathname);
    return document ?? json(404, { error: 'not_found' });
  }

  return {
    fetch: async (request) => {
      let response = await route(request);
      if (request.method === 'HEAD') {
        response = new Response(null, response);
      }
      return options.cors ? withCors(response, request, auth) : response;
    },
    setReady: (value) => {
      ready = value;
    },
    close: () => handler.close(),
  };
}
