export type PayloadLimits = {
  /** Longest array kept per top-level field. */
  maxItems?: number;
  /** Ceiling for the serialized payload in UTF-8 bytes, `_mcp` marker included. */
  maxBytes?: number;
  /** Which end of a cut list survives: `tail` for lists in chronological order, like the chat. */
  keep?: 'head' | 'tail';
};

const META_KEY = '_mcp';
export const DEFAULT_MAX_BYTES = 100_000;
/** Records nested deeper than this are not searched for something to shorten. */
const MAX_DEPTH = 3;
/** Ids the app keeps for its own bookkeeping; the model never needs them. */
const INTERNAL_FIELDS = new Set(['authUserId', 'importDuplicateKey', 'wgId']);

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function byteSize(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value));
}

/** Copies `value` without the internal fields, at any depth. */
function withoutInternal(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(withoutInternal);
  }
  if (!isRecord(value)) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !INTERNAL_FIELDS.has(key))
      .map(([key, field]) => [key, withoutInternal(field)]),
  );
}

/** The longest run of `items` from the start whose JSON fits `budget` bytes; at least one item. */
export function fitPage<T>(items: T[], budget: number): T[] {
  let used = 2;
  let count = 0;
  for (const item of items) {
    used += byteSize(item) + 1;
    if (used > budget && count > 0) {
      break;
    }
    count++;
  }
  return items.slice(0, count);
}

type Found = { path: string[]; size: number };

/** Path of the largest array (two items or more) or string, searched through nested records. */
function largest(record: Record<string, unknown>, depth = 0): Found | undefined {
  let best: Found | undefined;
  for (const [key, value] of Object.entries(record)) {
    let found: Found | undefined;
    if (isRecord(value)) {
      const inner = depth < MAX_DEPTH ? largest(value, depth + 1) : undefined;
      found = inner && { path: [key, ...inner.path], size: inner.size };
    } else if ((Array.isArray(value) || typeof value === 'string') && value.length > 1) {
      found = { path: [key], size: byteSize(value) };
    }
    if (found && (!best || found.size > best.size)) {
      best = found;
    }
  }
  return best;
}

/** Halves the list or string at `path` in place (records on the way were copied by the caller). */
function halveAt(record: Record<string, unknown>, path: string[], keep: 'head' | 'tail'): number {
  const [key = '', ...rest] = path;
  if (rest.length) {
    const inner = { ...(record[key] as Record<string, unknown>) };
    record[key] = inner;
    return halveAt(inner, rest, keep);
  }
  const value = record[key] as unknown[] | string;
  const half = Math.max(1, Math.floor(value.length / 2));
  record[key] = keep === 'tail' ? value.slice(value.length - half) : value.slice(0, half);
  return half;
}

/**
 * Prepares a route payload for the model: internal ids are dropped, top-level lists are cut to
 * `maxItems`, and while the JSON is over `maxBytes` the largest list or string, nested records
 * included, is halved. Every cut is announced in `_mcp` with what was kept and left out.
 */
export function capPayload(payload: unknown, limits: PayloadLimits = {}): unknown {
  const { maxItems, maxBytes = DEFAULT_MAX_BYTES, keep = 'head' } = limits;
  const clean = withoutInternal(payload);
  if (!isRecord(clean)) {
    return clean;
  }

  const out: Record<string, unknown> = { ...clean };
  /** Length before the first cut and length now, per cut field. */
  const cuts = new Map<string, { original: number; kept: number }>();
  const cut = (field: string, original: number, kept: number) => {
    cuts.set(field, { original: cuts.get(field)?.original ?? original, kept });
  };

  if (maxItems !== undefined) {
    for (const [key, value] of Object.entries(out)) {
      if (Array.isArray(value) && value.length > maxItems) {
        out[key] = keep === 'tail' ? value.slice(-maxItems) : value.slice(0, maxItems);
        cut(key, value.length, maxItems);
      }
    }
  }

  const marked = () =>
    cuts.size > 0
      ? {
          ...out,
          [META_KEY]: {
            truncated: true,
            fields: [...cuts].map(([field, { original, kept }]) => ({
              field,
              kept,
              omitted: original - kept,
            })),
            hint: 'the answer was too long and was cut: ask for less, e.g. with a limit, an offset, a shorter time window or fewer sections',
          },
        }
      : out;

  while (byteSize(marked()) > maxBytes) {
    const found = largest(out);
    if (!found) {
      return { [META_KEY]: { truncated: true, oversized: true, originalBytes: byteSize(clean) } };
    }
    const value = found.path.reduce<unknown>(
      (inner, key) => (inner as Record<string, unknown>)[key],
      out,
    ) as unknown[] | string;
    cut(found.path.join('.'), value.length, halveAt(out, found.path, keep));
  }
  return marked();
}
