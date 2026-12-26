import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

function isHttps(value: unknown) {
  if (typeof value !== 'string' || !URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === 'https:' && !url.username && !url.password && !url.hash;
}

// Only contact the supplied origin. Never follow redirects or URLs from discovery documents.
export async function checkHosted(endpoint: string, send = fetch) {
  const url = new URL(endpoint);
  assert(
    url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash,
    'Expected a public HTTPS endpoint without credentials, query or fragment',
  );
  url.pathname = url.pathname.replace(/\/+$/, '');
  async function request(path: string, status = 200, init?: RequestInit) {
    const response = await send(new URL(url.origin + path), {
      ...init,
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
    }).catch(() => {
      throw new Error(`${path}: request failed or timed out`);
    });
    assert(response.status === status, `${path}: expected ${status}, got ${response.status}`);
    return response;
  }
  async function document(path: string) {
    const response = await request(path);
    const data = await response.json().catch(() => null);
    assert(data && typeof data === 'object', `${path}: expected JSON`);
    return data;
  }

  const health = await document('/health');
  assert(
    health.status === 'ok' &&
      health.name === 'manawg-mcp' &&
      health.auth === 'oauth' &&
      health.mcpPath === url.pathname,
    '/health: expected ManaWG OAuth server at this path',
  );
  assert((await document('/ready')).ready === true, '/ready: server is not ready');

  const challenge = await request(url.pathname, 401, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
  });
  const header = challenge.headers.get('www-authenticate') ?? '';
  const metadata = `/.well-known/oauth-protected-resource${url.pathname}`;
  assert(
    /^Bearer /i.test(header) &&
      /(?:^|[ ,])resource_metadata="([^"]+)"/i.exec(header)?.[1] === url.origin + metadata,
    'Missing or incorrect OAuth resource_metadata challenge',
  );
  const resource = await document(metadata);
  assert(resource.resource === url.href, 'Discovery advertises a different MCP endpoint');
  const issuer = await document('/.well-known/oauth-authorization-server');
  assert(
    isHttps(issuer.issuer) &&
      Array.isArray(resource.authorization_servers) &&
      resource.authorization_servers.includes(issuer.issuer),
    'OAuth issuer does not match the protected resource',
  );
  for (const field of ['authorization_endpoint', 'token_endpoint']) {
    assert(isHttps(issuer[field]), `Missing or invalid OAuth ${field}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await checkHosted(process.argv[2] ?? 'https://mcp.manawg.com/mcp');
    console.log(
      'OK: health, readiness, 401 challenge and OAuth discovery. Sign-in was not tested.',
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Hosted check failed');
    process.exitCode = 1;
  }
}
