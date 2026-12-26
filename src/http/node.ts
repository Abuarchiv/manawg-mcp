import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import { setTimeout as sleep } from 'node:timers/promises';
import { isLoopbackHost } from '../config.js';
import { JSON_CONTENT_TYPE } from './cors.js';
import { createHttpHandler, type HttpHandlerOptions } from './handler.js';

export type HttpServerOptions = HttpHandlerOptions & {
  host: string;
  port: number;
  drainMs: number;
};

export type RunningHttpServer = {
  /** The MCP endpoint, for example `http://127.0.0.1:8080/mcp`. */
  url: string;
  /** Scheme, host and port without the path. */
  origin: string;
  port: number;
  /** Reports `/ready` as 503 for the drain window, then stops accepting and closes connections. */
  close: () => Promise<void>;
};

// Clients take the server's icon from its domain. Vercel serves public/ itself, Node does not.
const ICONS = new Map(
  [
    ['/favicon.ico', 'image/x-icon'],
    ['/favicon.svg', 'image/svg+xml'],
  ].map(([path, type]) => [
    path,
    { type, body: readFileSync(new URL(`../../public${path}`, import.meta.url)) },
  ]),
);

function toWebRequest(request: IncomingMessage, response: ServerResponse, url: URL): Request {
  const method = request.method ?? 'GET';
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) headers.append(name, item);
    } else {
      headers.set(name, value);
    }
  }
  // The response closes when the client goes away; the request closes once its body is read.
  const disconnected = new AbortController();
  response.once('close', () => disconnected.abort());
  const init: RequestInit & { duplex?: 'half' } = { method, headers, signal: disconnected.signal };
  if (method !== 'GET' && method !== 'HEAD') {
    init.body = request as unknown as BodyInit;
    init.duplex = 'half';
  }
  return new Request(url, init);
}

async function writeResponse(response: Response, res: ServerResponse): Promise<void> {
  res.writeHead(response.status, [...response.headers].flat());
  if (!response.body) {
    res.end();
    return;
  }
  try {
    await pipeline(Readable.fromWeb(response.body as ReadableStream<Uint8Array>), res);
  } catch (error) {
    // The client going away mid-stream is routine; anything else is a failure of the response.
    if ((error as NodeJS.ErrnoException).code !== 'ERR_STREAM_PREMATURE_CLOSE') {
      throw error;
    }
  }
}

/** Node listener around {@link createHttpHandler}, with readiness drain on shutdown. */
export function startHttpServer(options: HttpServerOptions): Promise<RunningHttpServer> {
  const handler = createHttpHandler({
    ...options,
    // Only the keyless mode needs it: with an API key or OAuth a rebound page has no credential,
    // and a loopback bind behind a reverse proxy keeps working.
    localOnly: options.localOnly ?? (options.auth.kind === 'open' && isLoopbackHost(options.host)),
  });
  const server = createServer((request, response) => {
    const icon = request.method === 'GET' && ICONS.get(request.url ?? '');
    if (icon) {
      response.writeHead(200, { 'content-type': icon.type, 'cache-control': 'max-age=86400' });
      response.end(icon.body);
      return;
    }
    let webRequest: Request;
    try {
      const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);
      webRequest = toWebRequest(request, response, url);
    } catch {
      // A malformed Host or request target must not reach an uncaught exception.
      response.writeHead(400, { 'content-type': JSON_CONTENT_TYPE });
      response.end(JSON.stringify({ error: 'bad_request' }));
      return;
    }
    void handler
      .fetch(webRequest)
      .then((answer) => writeResponse(answer, response))
      .catch((error: unknown) => {
        if (response.headersSent) {
          response.destroy();
        } else {
          response.writeHead(500, { 'content-type': JSON_CONTENT_TYPE });
          response.end(JSON.stringify({ error: 'internal_error' }));
        }
        options.onServerError?.(error instanceof Error ? error : new Error(String(error)));
      });
  });
  server.headersTimeout = 15_000;
  server.requestTimeout = 60_000;

  return new Promise<RunningHttpServer>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, options.host, () => {
      server.removeListener('error', reject);
      const { port } = server.address() as AddressInfo;
      const host = options.host === '0.0.0.0' || options.host === '::' ? '127.0.0.1' : options.host;
      const origin = `http://${host.includes(':') ? `[${host}]` : host}:${port}`;
      let shutdown: Promise<void> | undefined;
      resolve({
        port,
        origin,
        url: origin + options.path,
        close: () => {
          shutdown ??= (async () => {
            handler.setReady(false);
            if (options.drainMs > 0) {
              // Still accepting: the readiness probe has to answer 503 first.
              await sleep(options.drainMs);
            }
            const stopped = new Promise<void>((done) => server.close(() => done()));
            server.closeIdleConnections();
            await handler.close();
            server.closeAllConnections();
            await stopped;
          })();
          return shutdown;
        },
      });
    });
  });
}
