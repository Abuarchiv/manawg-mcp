import { type McpServer, ResourceNotFoundError } from '@modelcontextprotocol/server';
import type { ManaWgClient, RequestScope } from '../app/client.js';
import { ManaWgError } from '../app/errors.js';
import { reportFailure } from '../app/reporting.js';
import { capPayload } from './results.js';

/** A read-only view a client can attach as context; each mirrors one read tool. */
export type ResourceDef = {
  name: string;
  uri: string;
  title: string;
  description: string;
  path: string[];
  scope?: RequestScope;
};

export const RESOURCE_DEFS: ResourceDef[] = [
  {
    name: 'flat',
    uri: 'manawg://current/flat',
    title: 'Current flat',
    description:
      'The flat, its members with their ids and your own member id, as flat_get returns them.',
    path: [],
  },
  {
    name: 'summary',
    uri: 'manawg://current/summary',
    title: 'Flat summary',
    description:
      'Balances, spending, shopping and chores of the flat at a glance, as flat_summary returns them.',
    path: ['dashboard'],
  },
  {
    name: 'flats',
    uri: 'manawg://flats',
    title: 'Your flats',
    description:
      'The flats of the signed-in account with their share codes, as flat_list returns them.',
    path: ['mine'],
    scope: 'account',
  },
];

const JSON_MIME = 'application/json';

export function registerResource(server: McpServer, client: ManaWgClient, def: ResourceDef): void {
  server.registerResource(
    def.name,
    def.uri,
    { title: def.title, description: def.description, mimeType: JSON_MIME },
    async (uri, ctx) => {
      try {
        const payload = await client.call({
          method: 'GET',
          path: def.path,
          scope: def.scope,
          signal: ctx.mcpReq.signal,
        });
        const text = JSON.stringify(capPayload(payload));
        return { contents: [{ uri: uri.href, mimeType: JSON_MIME, text }] };
      } catch (error) {
        const message = reportFailure(`resources/read ${def.uri}`, error, ctx.mcpReq.signal);
        // A flat the account cannot reach is a resource that does not exist, not a server fault.
        if (error instanceof ManaWgError && error.status === 404) {
          throw new ResourceNotFoundError(uri.href, message);
        }
        throw new Error(message);
      }
    },
  );
}
