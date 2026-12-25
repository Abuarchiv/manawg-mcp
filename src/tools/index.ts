import { calendarTools } from './calendar.js';
import { chatTools } from './chat.js';
import { choreTools } from './chores.js';
import type { ToolDef } from './define.js';
import { memberTools } from './members.js';
import { moneyTools } from './money.js';
import { overviewTools } from './overview.js';
import { postTools } from './posts.js';
import { recurringTools } from './recurring.js';
import { shoppingTools } from './shopping.js';
import { supplyTools } from './supplies.js';
import { TOOLSET_NAMES, type ToolsetName, toolsetEnabled } from './toolsets.js';

/** The tools of each MANAWG_TOOLSETS group (names in ../toolsets.ts). */
const TOOLSETS = {
  overview: overviewTools,
  members: memberTools,
  money: moneyTools,
  recurring: recurringTools,
  shopping: shoppingTools,
  supplies: supplyTools,
  chores: choreTools,
  posts: postTools,
  chat: chatTools,
  calendar: calendarTools,
} as const satisfies Record<ToolsetName, ToolDef[]>;

/** A tool together with the MANAWG_TOOLSETS group it was registered under. */
type RegisteredTool = ToolDef & { toolset: ToolsetName };

export const TOOL_DEFS: RegisteredTool[] = TOOLSET_NAMES.flatMap((name) =>
  TOOLSETS[name].map((tool) => ({ ...tool, toolset: name })),
);

/**
 * Drops the tools outside the chosen toolsets when a list is given (`undefined` keeps every
 * toolset). The `overview` toolset is always kept.
 */
export function selectTools(
  tools: RegisteredTool[],
  toolsets?: readonly ToolsetName[],
): RegisteredTool[] {
  return tools.filter((tool) => toolsetEnabled(tool.toolset, toolsets));
}
