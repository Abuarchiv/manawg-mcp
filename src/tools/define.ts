import type { z } from 'zod';
import type { HttpMethod, QueryParams, RequestScope, Route } from '../app/client.js';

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
   * The part of the result later calls rely on, as a loose object: the client may validate it and
   * the model learns the shape. Only for results the app returns in a fixed form.
   */
  output?: z.ZodObject;
  /** The end of a list that survives a cut: `tail` for a list in chronological order. */
  keep?: 'tail';
  /**
   * The question put to the user before a call that cannot be undone or that contacts people
   * runs; `undefined` when this input needs none. `MANAWG_ALLOW_DESTRUCTIVE` skips the question.
   */
  confirm?(input: z.output<TInput>): string | undefined;
  scope?: RequestScope;
  /** What the call does to the flat's data, when the method says otherwise (see `toolEffect`). */
  effect?: Effect;
  /** Repeating the call with the same input changes nothing more; reads and deletes are by default. */
  idempotent?: boolean;
  /** The call reaches people outside the flat, such as an email to an address. */
  openWorld?: true;
};

export type Effect = 'read' | 'create' | 'update' | 'delete';

const EFFECT_OF_METHOD: Record<HttpMethod, Effect> = {
  GET: 'read',
  POST: 'create',
  PATCH: 'update',
  DELETE: 'delete',
};

export type ToolDef = ToolSpec<z.ZodObject>;

export function defineTool<TInput extends z.ZodObject>(spec: ToolSpec<TInput>): ToolDef {
  return spec;
}

export function routeMethod(route: Route): HttpMethod {
  return route.slice(0, route.indexOf(' ')) as HttpMethod;
}

export function toolEffect(def: ToolDef): Effect {
  return def.effect ?? EFFECT_OF_METHOD[routeMethod(def.route)];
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
