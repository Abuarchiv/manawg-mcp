import type { RequestScope, Route } from './client.js';
import contract from './contract.json' with { type: 'json' };

/** Every `METHOD /api/wg/...` route the app serves; dynamic segments read `{}`. */
export const APP_ROUTES: ReadonlySet<string> = new Set(contract.routes);

/** Error codes the app's server code can answer with. */
export const APP_ERROR_CODES: readonly string[] = contract.errorCodes;

const REPLAY_ROUTES: ReadonlySet<string> = new Set(contract.replayRoutes);

/** `PATCH /expenses/{id}` of a flat-scoped tool is the app route `PATCH /api/wg/{}/expenses/{}`. */
export function appRoute(route: Route, scope: RequestScope = 'wg'): string {
  const space = route.indexOf(' ');
  const path = route.slice(space + 1).replace(/\{\w+\}/g, '{}');
  const prefix = scope === 'account' ? '/api/wg' : '/api/wg/{}';
  return `${route.slice(0, space)} ${prefix}${path === '/' ? '' : path}`;
}

/** The app stores the first answer under the request's Idempotency-Key and replays it to a retry. */
export function isReplayRoute(route: Route, scope?: RequestScope): boolean {
  return REPLAY_ROUTES.has(appRoute(route, scope));
}
