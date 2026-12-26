// Exercise the built CLI on loopback with isolated credentials and session cache.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'live-check-'));
let scenario = 'rejected';
let attempts = 0;
let reads = 0;
const server = createServer((req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.url.startsWith('/auth/v1/token?')) {
    attempts++;
    if (scenario !== 'rejected') {
      res.end(
        JSON.stringify({
          access_token: 'test-access',
          refresh_token: 'test-refresh',
          expires_in: 3600,
        }),
      );
      return;
    }
    res.statusCode = 401;
  } else if (req.url.startsWith('/api/')) {
    reads++;
    res.end(JSON.stringify('private-response'));
    return;
  } else if (scenario === 'html' && req.url === '/auth/v1/health') {
    res.setHeader('content-type', 'text/html');
    res.end('<html>private-response</html>');
    return;
  } else if (scenario === 'unhealthy' && req.url === '/auth/v1/health') {
    res.statusCode = 403;
  }
  res.end('{}');
});
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  for (const mode of ['rejected', 'unhealthy', 'html', 'healthy']) {
    scenario = mode;
    attempts = 0;
    reads = 0;
    const child = spawn(process.execPath, ['scripts/live-check.mjs'], {
      timeout: 10000,
      env: {
        MANAWG_ENV_FILE: join(dir, 'env'),
        MANAWG_SESSION_CACHE: join(dir, mode),
        MANAWG_BASE_URL: origin,
        MANAWG_SUPABASE_URL: origin,
        MANAWG_SUPABASE_PUBLISHABLE_KEY: 'test-key',
        MANAWG_EMAIL: 'test@example.test',
        MANAWG_PASSWORD: 'placeholder-password',
        MANAWG_WG_CODE: 'K7Q2M9XD',
      },
    });
    let output = '';
    for (const stream of [child.stdout, child.stderr]) {
      stream.on('data', (chunk) => {
        output += chunk;
      });
    }
    const [code] = await once(child, 'close');
    assert.equal(code, mode === 'healthy' ? 0 : 1, output);
    assert.equal(attempts, 1);
    if (mode === 'rejected') {
      assert.match(output, /session: failed/);
      assert.equal(reads, 0);
    } else {
      assert.match(output, /recurring: ok/);
      assert(reads > 0);
      if (mode === 'html') assert.match(output, /supabase_reachable: failed .*invalid_response/);
      if (mode === 'unhealthy') assert.match(output, /supabase_reachable: failed .*status=403/);
    }
    assert.doesNotMatch(
      output,
      /K7Q|K7\*\*\*D|placeholder-password|private-response|test-access|test-refresh/,
    );
  }
  console.log('live-check smoke: OK');
} finally {
  server.close();
  rmSync(dir, { recursive: true, force: true });
}
