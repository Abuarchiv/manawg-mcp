import { afterEach, expect, it, vi } from 'vitest';
import { useHarness } from './helpers/app.js';

const harness = useHarness();

afterEach(() => {
  vi.restoreAllMocks();
});

it('logs why a resource read failed while answering the client without the cause', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const h = await harness();

  await h.app.goOffline();
  await expect(h.client.readResource({ uri: 'manawg://current/summary' })).rejects.toThrow(
    /^ManaWG request failed: auth_failed$/,
  );
  expect(log).toHaveBeenCalledWith(
    expect.stringContaining('failure source=resources/read manawg://current/summary'),
  );
});
