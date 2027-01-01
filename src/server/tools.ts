import {
  acceptedContent,
  CLIENT_CAPABILITIES_META_KEY,
  type ClientCapabilities,
  inputRequired,
  inputResponse,
  type McpServer,
  type ServerContext,
} from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { ManaWgClient, WgRequest } from '../app/client.js';
import { isReplayRoute } from '../app/contract.js';
import { describeError, ManaWgError } from '../app/errors.js';
import { reportFailure } from '../app/reporting.js';
import { SHARE_CODE_PATTERN } from '../config.js';
import { type ToolDef, toolEffect, toRequest } from '../tools/define.js';
import { capPayload, isRecord } from './results.js';

const wgCodeInput = z
  .string()
  .trim()
  .toUpperCase()
  .refine((code) => SHARE_CODE_PATTERN.test(code), 'Invalid share code')
  .optional()
  .describe('Flat share code from flat_list; omit if the account has one flat.');

/** WG-scoped tools take an optional `wgCode`, so one connection can serve several flats. */
function inputSchema(def: ToolDef): z.ZodObject {
  // `safeExtend` keeps strictness and refinements (`extend` refuses refined objects).
  return def.scope === 'account' ? def.input : def.input.safeExtend({ wgCode: wgCodeInput });
}

const CONFIRM_KEY = 'confirm';
const confirmation = z.object({
  confirm: z.boolean().describe('Yes, do it'),
});

/** Form elicitation needs `elicitation.form`; an empty `elicitation` object implies it. */
function canAsk(server: McpServer, ctx: ServerContext): boolean {
  // A 2026-07-28 request carries the client's capabilities; a 2025 connection declared them once,
  // at initialize, and the server keeps them (none on stateless 2025 HTTP).
  // The SDK types the envelope as an empty object, hence the cast.
  const envelope = ctx.mcpReq.envelope as Record<string, unknown> | undefined;
  const declared =
    (envelope?.[CLIENT_CAPABILITIES_META_KEY] as ClientCapabilities | undefined) ??
    server.server.getClientCapabilities();
  const elicitation = declared?.elicitation;
  return (
    elicitation !== undefined && (elicitation.form !== undefined || elicitation.url === undefined)
  );
}

function refusal(code: 'confirmation_unavailable' | 'confirmation_declined') {
  return {
    isError: true,
    content: [{ type: 'text' as const, text: describeError(new ManaWgError(code, 0)) }],
  };
}

export function registerTool(
  server: McpServer,
  client: ManaWgClient,
  def: ToolDef,
  { askFirst }: { askFirst: boolean },
): void {
  const effect = toolEffect(def);
  server.registerTool(
    def.name,
    {
      title: def.title,
      description: def.description,
      inputSchema: inputSchema(def),
      outputSchema: def.output,
      annotations: {
        readOnlyHint: effect === 'read',
        destructiveHint: effect === 'update' || effect === 'delete' || def.confirm !== undefined,
        idempotentHint: def.idempotent ?? (effect === 'read' || effect === 'delete'),
        openWorldHint: def.openWorld === true,
      },
    },
    // The SDK has already validated `args` against `def.input` at this point.
    async (input, ctx) => {
      const { wgCode, ...args } = input as { wgCode?: string } & Record<string, unknown>;
      // Multi round-trip: the first call returns the question, the client asks the user and calls
      // again with the answer in inputResponses (on 2025 stdio the SDK does both legs itself).
      const question = askFirst ? def.confirm?.(args) : undefined;
      if (question) {
        if (inputResponse(ctx.mcpReq.inputResponses, CONFIRM_KEY).kind === 'missing') {
          if (!canAsk(server, ctx)) {
            return refusal('confirmation_unavailable');
          }
          return inputRequired({
            inputRequests: {
              [CONFIRM_KEY]: inputRequired.elicit({
                message: question,
                requestedSchema: confirmation,
              }),
            },
          });
        }
        if (
          acceptedContent(ctx.mcpReq.inputResponses, CONFIRM_KEY, confirmation)?.confirm !== true
        ) {
          return refusal('confirmation_declined');
        }
      }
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
        const payload = capPayload(shaped, { keep: def.keep });
        // The SDK refuses such a result only after this handler returned, where nothing logs it.
        if (def.output && !def.output.safeParse(payload).success) {
          reportFailure(def.name, new ManaWgError('invalid_response', 200), ctx.mcpReq.signal);
        }
        return {
          content: [{ type: 'text' as const, text: JSON.stringify(payload) }],
          ...(isRecord(payload) ? { structuredContent: payload } : {}),
        };
      } catch (error) {
        return {
          isError: true,
          content: [
            { type: 'text' as const, text: reportFailure(def.name, error, ctx.mcpReq.signal) },
          ],
        };
      }
    },
  );
}
