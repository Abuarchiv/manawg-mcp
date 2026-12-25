import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { ManaWgClient, WgRequest } from '../app/client.js';
import { isReplayRoute } from '../app/contract.js';
import { reportFailure } from '../app/errors.js';
import { SHARE_CODE_PATTERN } from '../config.js';
import { routeMethod, type ToolDef, toRequest } from '../tools/define.js';
import { capPayload, DEFAULT_MAX_BYTES, isRecord } from './results.js';

const wgCodeInput = z
  .string()
  .trim()
  .toUpperCase()
  .regex(SHARE_CODE_PATTERN)
  .optional()
  .describe(
    'Share code of the flat (code from wg_list). Leave it out when the account belongs to one flat.',
  );

/** WG-scoped tools take an optional `wgCode`, so one connection can serve several flats. */
function inputSchema(def: ToolDef): z.ZodObject {
  // `safeExtend` keeps strictness and refinements (`extend` refuses refined objects).
  return def.scope === 'account' ? def.input : def.input.safeExtend({ wgCode: wgCodeInput });
}

export function registerTool(server: McpServer, client: ManaWgClient, def: ToolDef): void {
  server.registerTool(
    def.name,
    {
      title: def.title,
      description: def.description,
      inputSchema: inputSchema(def),
      annotations: {
        readOnlyHint: def.readOnly ?? routeMethod(def.route) === 'GET',
        destructiveHint: def.gate === 'destructive',
        idempotentHint: def.idempotent ?? routeMethod(def.route) === 'GET',
      },
    },
    // The SDK has already validated `args` against `def.input` at this point.
    async (input, ctx) => {
      const { wgCode, ...args } = input as { wgCode?: string } & Record<string, unknown>;
      const request: WgRequest = {
        ...toRequest(def, args),
        // A client that cancels or disconnects stops the upstream call and its retries.
        signal: ctx.mcpReq.signal,
        wgCode,
        scope: def.scope,
        replay: isReplayRoute(def.route, def.scope),
      };
      try {
        const upstream = await client.call(request);
        const shaped = def.transform ? def.transform(args, upstream) : upstream;
        const payload = capPayload(shaped, { maxBytes: DEFAULT_MAX_BYTES });
        return {
          content: [{ type: 'text' as const, text: JSON.stringify(payload) }],
          ...(isRecord(payload) ? { structuredContent: payload } : {}),
        };
      } catch (error) {
        return {
          isError: true,
          content: [{ type: 'text' as const, text: reportFailure(def.name, error) }],
        };
      }
    },
  );
}
