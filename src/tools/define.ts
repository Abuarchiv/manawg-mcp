import type { z } from 'zod';
import type { HttpMethod, QueryParams, RequestScope } from '../app/client.js';

/**
 * `METHOD /path` of the app route a tool calls, relative to the flat (`/api/wg/<code>`), or to
 * `/api/wg` for account tools. A `{name}` segment takes the input field of that name.
 */
export type Route = `${HttpMethod} /${string}`;

type ToolGate = 'destructive';

type ToolSpec<TInput extends z.ZodObject> = {
  name: string;
  title: string;
  description: string;
  route: Route;
  input: TInput;
  // Method syntax keeps these parameters bivariant, so a spec typed against its own input is a
  // ToolDef without a cast. The SDK validates arguments against `input` before any of them runs.
  /**
   * Request body. Without `body` and `query`, POST and PATCH send the input fields that are not
   * path segments as the body, GET and DELETE as the query string.
   */
  body?(input: z.output<TInput>): unknown;
  /** Query string, see `body`. */
  query?(input: z.output<TInput>): QueryParams;
  /** Reshapes the route payload before it is returned to the model. */
  transform?(input: z.output<TInput>, payload: unknown): unknown;
  /**
   * `destructive` tools are only registered when `MANAWG_ALLOW_DESTRUCTIVE` is set. Besides
   * deletions it covers tools that notify people (`reminder_send`, `invite_email`).
   */
  gate?: ToolGate;
  scope?: RequestScope;
  /** Overrides the `readOnlyHint` derived from the method (e.g. a side-effect-free POST). */
  readOnly?: boolean;
  /** Marks a non-GET tool as idempotent: repeating the call with the same input changes nothing more. */
  idempotent?: boolean;
};

export type ToolDef = ToolSpec<z.ZodObject>;

export function defineTool<TInput extends z.ZodObject>(spec: ToolSpec<TInput>): ToolDef {
  return spec;
}

export function routeMethod(route: Route): HttpMethod {
  return route.slice(0, route.indexOf(' ')) as HttpMethod;
}

/** The app request for a validated tool input (without `wgCode`). */
export function toRequest(def: ToolDef, input: Record<string, unknown>) {
  const method = routeMethod(def.route);
  const segments = def.route
    .slice(method.length + 1)
    .split('/')
    .filter(Boolean);
  const params = new Set<string>();
  const path = segments.map((segment) => {
    const name = /^\{(\w+)\}$/.exec(segment)?.[1];
    if (name === undefined) return segment;
    params.add(name);
    return String(input[name]);
  });
  const rest = Object.fromEntries(
    Object.entries(input).filter(([name, value]) => !params.has(name) && value !== undefined),
  );
  // An explicit body or query replaces the default mapping of the remaining fields.
  const byDefault = !def.body && !def.query && Object.keys(rest).length > 0;
  const sendsBody = method === 'POST' || method === 'PATCH';
  return {
    method,
    path,
    query: def.query
      ? def.query(input)
      : byDefault && !sendsBody
        ? (rest as QueryParams)
        : undefined,
    body: def.body ? def.body(input) : byDefault && sendsBody ? rest : undefined,
  };
}
