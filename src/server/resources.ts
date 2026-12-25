import {
  type McpServer,
  ProtocolError,
  ProtocolErrorCode,
  ResourceNotFoundError,
  ResourceTemplate,
} from '@modelcontextprotocol/server';
import type { ManaWgClient, QueryParams, RequestScope, WgRequest } from '../app/client.js';
import { describeError, describeFailure, ManaWgError, reportFailure } from '../app/errors.js';
import { uuid } from '../tools/fields.js';
import { capPayload, isRecord, type PayloadLimits } from './results.js';

/** Entities listed per template: enough to pick from, cheap to fetch on every resources/list. */
export const ENTITY_LIST_LIMIT = 50;

export type ResourceDef = {
  name: string;
  uri: string;
  title: string;
  description: string;
  path: string[];
  query?: QueryParams;
  scope?: RequestScope;
  limits?: PayloadLimits;
};

type ResourceSpec = Omit<ResourceDef, 'uri'>;

function resource(spec: ResourceSpec): ResourceDef {
  return { ...spec, uri: `manawg://current/${spec.name}` };
}

export const RESOURCE_DEFS: ResourceDef[] = [
  resource({
    name: 'dashboard',
    title: 'ManaWG dashboard',
    description:
      'Aggregated overall picture: balances, spending per day, open shopping, upcoming chores, posts and flat health.',
    path: ['dashboard'],
  }),
  resource({
    name: 'members',
    title: 'Flat members',
    description:
      'Flat manifest with name, share code, all members (id, name, color) and currentMember (memberId, name).',
    path: [],
  }),
  resource({
    name: 'expenses',
    title: 'Expenses and splits',
    description:
      'Newest expenses with debtor splits and payments; the list is capped at 100 entries (_mcp.truncated), the full list is in expenses_list with limit/offset.',
    path: ['expenses'],
    limits: { maxItems: 100, maxBytes: 40_000 },
  }),
  resource({
    name: 'recurring',
    title: 'Fixed costs',
    description: 'Recurring expenses with interval, next due date, pause state and splits.',
    path: ['recurring-expenses'],
  }),
  resource({
    name: 'shopping',
    title: 'Shopping list',
    description: 'Open and bought items with who added them and when they were bought.',
    path: ['shopping'],
  }),
  resource({
    name: 'inventory',
    title: 'Supplies',
    description: 'Supply items with stock, threshold, unit and category.',
    path: ['inventory'],
  }),
  resource({
    name: 'chores',
    title: 'Cleaning rota',
    description: 'Chores with assignee, interval and next due date.',
    path: ['chores'],
  }),
  resource({
    name: 'notes',
    title: 'Noticeboard',
    description: 'Posts with status, reactions, takers and comments.',
    path: ['announcements'],
  }),
  resource({
    name: 'chat',
    title: 'Chat',
    description: 'The 50 newest chat messages with reactions and mentions.',
    path: ['chat', 'messages'],
    query: { limit: 50 },
  }),
  resource({
    name: 'events',
    title: 'Calendar',
    description: 'Flat events with times, location and recurrence rule.',
    path: ['events'],
  }),
  resource({
    name: 'absences',
    title: 'Absences',
    description: 'Current and upcoming absences of the members.',
    path: ['absences'],
  }),
  resource({
    name: 'activity',
    title: 'Activity feed',
    description: 'Chronological timeline of all changes plus active reminders.',
    path: ['activity'],
  }),
  resource({
    name: 'wg',
    title: 'Your flats',
    description:
      'All flats of the signed-in account with name, code and memberId (route /api/wg/mine).',
    path: ['mine'],
    scope: 'account',
  }),
];

export type ResourceTemplateDef = {
  name: string;
  uriTemplate: string;
  title: string;
  description: string;
  path: (id: string) => string[];
  /** Collection route that enumerates the entities, for resources/list and completion. */
  list: { path: string[]; key: string; label: string; query?: QueryParams };
};

function entityResource(
  name: string,
  title: string,
  description: string,
  segments: string[],
  list: { key: string; label: string; query?: QueryParams },
): ResourceTemplateDef {
  return {
    name,
    uriTemplate: `manawg://current/${name}/{id}`,
    title,
    description,
    path: (id) => [...segments, id],
    list: { path: segments, ...list },
  };
}

/** Single-entity URIs for the routes that answer GET on their own. */
export const RESOURCE_TEMPLATE_DEFS: ResourceTemplateDef[] = [
  entityResource('event', 'Event', 'One calendar event by id (events/[id]).', ['events'], {
    key: 'events',
    label: 'title',
  }),
  entityResource('chore', 'Chore', 'One chore by id (chores/[id]).', ['chores'], {
    key: 'chores',
    label: 'title',
  }),
  entityResource('member', 'Member', 'One member by id (members/[id]).', ['members'], {
    key: 'members',
    label: 'name',
    query: { limit: ENTITY_LIST_LIMIT },
  }),
  entityResource(
    'recurring',
    'Fixed-cost template',
    'One fixed-cost template by id (recurring-expenses/[id]).',
    ['recurring-expenses'],
    { key: 'recurringExpenses', label: 'description' },
  ),
];

const JSON_MIME = 'application/json';

/** Fetches a route and returns it as a bounded JSON resource body, with sanitized failures. */
async function readJsonResource(
  client: ManaWgClient,
  request: WgRequest,
  uri: URL,
  limits: PayloadLimits = {},
) {
  try {
    const payload = await client.call(request);
    const capped = capPayload(payload, limits);
    return { contents: [{ uri: uri.href, mimeType: JSON_MIME, text: JSON.stringify(capped) }] };
  } catch (error) {
    const message = reportFailure(`resources/read ${uri.href}`, error);
    // A missing entity is a resource that does not exist, not a server fault.
    if (error instanceof ManaWgError && error.status === 404) {
      throw new ResourceNotFoundError(uri.href, message);
    }
    throw new Error(message);
  }
}

export function registerResource(server: McpServer, client: ManaWgClient, def: ResourceDef): void {
  server.registerResource(
    def.name,
    def.uri,
    { title: def.title, description: def.description, mimeType: JSON_MIME },
    (uri, ctx) =>
      readJsonResource(
        client,
        {
          method: 'GET',
          path: def.path,
          scope: def.scope,
          query: def.query,
          signal: ctx.mcpReq.signal,
        },
        uri,
        def.limits,
      ),
  );
}

type EntityRef = { id: string; label: string };

/**
 * Enumerates the entities behind a template for resources/list and id completion. Failures give
 * an empty list: an account without a unique flat, a rate limit or an outage must not break
 * listing the other resources.
 */
async function listEntities(client: ManaWgClient, def: ResourceTemplateDef): Promise<EntityRef[]> {
  try {
    const payload = await client.call({
      method: 'GET',
      path: def.list.path,
      query: def.list.query,
    });
    const items = isRecord(payload) ? payload[def.list.key] : undefined;
    if (!Array.isArray(items)) return [];
    return items.flatMap((item) => {
      const id = isRecord(item) ? uuid.safeParse(item.id) : undefined;
      if (!isRecord(item) || !id?.success) return [];
      const label = item[def.list.label];
      return [{ id: id.data, label: typeof label === 'string' && label ? label : id.data }];
    });
  } catch (error) {
    console.error(describeFailure(`resources/list ${def.name}`, error));
    return [];
  }
}

export function registerEntityResource(
  server: McpServer,
  client: ManaWgClient,
  def: ResourceTemplateDef,
): void {
  server.registerResource(
    def.name,
    new ResourceTemplate(def.uriTemplate, {
      list: async () => ({
        resources: (await listEntities(client, def)).slice(0, ENTITY_LIST_LIMIT).map((entity) => ({
          uri: def.uriTemplate.replace('{id}', entity.id),
          name: entity.label,
          mimeType: JSON_MIME,
        })),
      }),
      complete: {
        id: async (value) =>
          (await listEntities(client, def))
            .map((entity) => entity.id)
            .filter((id) => id.startsWith(value.toLowerCase())),
      },
    }),
    { title: def.title, description: def.description, mimeType: JSON_MIME },
    (uri, variables, ctx) => {
      const id = uuid.safeParse(variables.id);
      if (!id.success) {
        throw new ProtocolError(
          ProtocolErrorCode.InvalidParams,
          describeError(new ManaWgError('id_invalid', 400)),
        );
      }
      return readJsonResource(
        client,
        { method: 'GET', path: def.path(id.data), signal: ctx.mcpReq.signal },
        uri,
      );
    },
  );
}
