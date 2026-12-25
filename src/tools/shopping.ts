import { z } from 'zod';
import { defineTool } from './define.js';
import { isoDateTime, uuid } from './fields.js';

const itemName = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .describe(
    'Item name as shown on the list, for example "Oat milk". Compared to open items to detect duplicates.',
  );
const quantity = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .optional()
  .describe(
    'Free-text amount shown next to the name, for example "2" or "1 kg". Omit when no amount is needed.',
  );
const expectedUpdatedAt = isoDateTime.describe(
  "The item's updatedAt exactly as returned by shopping_list (ISO 8601 with offset). Guards against concurrent edits.",
);
const expectedBoughtAt = isoDateTime
  .nullable()
  .describe(
    "The item's boughtAt exactly as returned by shopping_list, or null if it is still open. Guards against concurrent edits.",
  );

export const shoppingTools = [
  defineTool({
    name: 'shopping_list',
    title: 'Read the shopping list',
    description:
      "Read the flat's shopping list: every open item (oldest first), followed by the most recently bought items (newest first, capped at about 1000). Each item has id, name, quantity, addedBy/addedByName, boughtBy, boughtAt (null while open) and updatedAt. Call it first to get the id (for shopping_update and shopping_delete) and the updatedAt and boughtAt that shopping_update requires, or to check for an open duplicate before shopping_add. For supplies stock instead of things to buy, use supply_list.",
    route: 'GET /shopping',
    input: z.strictObject({}),
  }),
  defineTool({
    name: 'shopping_add',
    title: 'Add a shopping item',
    description:
      "Add one item to the flat's shared shopping list, optionally with a quantity. Use it when something needs to be bought; to tick off an existing item use shopping_update, and to track household stock use supply_add. Every other member gets a notification (a system notice and a push; the caller is excluded). Fails with 409 shopping_item_duplicate when an open item with the same name already exists, so read shopping_list first instead of retrying. Rate limited per member (too_many_requests with retry_after_s). Returns the created item.",
    route: 'POST /shopping',
    input: z.strictObject({
      name: itemName,
      quantity,
      bought: z
        .boolean()
        .default(false)
        .describe(
          'Set true to record an item that was already bought, so it lands directly in the bought history. Leave false for something still to buy.',
        ),
    }),
  }),
  defineTool({
    name: 'shopping_update',
    title: 'Tick off or edit a shopping item',
    description:
      "Mark an item as bought (bought true), put it back on the list (bought false), or rename it or change its quantity; send only what changes. Any member may do it. Pass updatedAt and boughtAt from shopping_list unchanged: if someone changed the item since, 409 shopping_item_changed and nothing is written, so read the list again. Ticking off records the caller as boughtBy. Reopening or renaming onto another open item's name gives 409 shopping_item_duplicate. Nobody is notified. Returns the updated item.",
    route: 'PATCH /shopping/{id}',
    input: z
      .strictObject({
        id: uuid.describe('Id of the shopping item, from shopping_list.'),
        bought: z
          .boolean()
          .optional()
          .describe('true marks the item as bought by the caller; false reopens a bought item.'),
        name: itemName.optional().describe('New item name. Omit to keep the current one.'),
        quantity: z
          .string()
          .trim()
          .max(40)
          .nullable()
          .optional()
          .describe(
            'New free-text amount, for example "2" or "1 kg". Send null or an empty string to clear it. Omit to keep the current one.',
          ),
        expectedUpdatedAt,
        expectedBoughtAt,
      })
      .refine(
        (input) =>
          input.bought !== undefined || input.name !== undefined || input.quantity !== undefined,
        { message: 'Send at least one of bought, name and quantity', path: ['bought'] },
      ),
  }),
  defineTool({
    name: 'shopping_delete',
    title: 'Remove a shopping item',
    description:
      'Permanently delete a single shopping item, open or bought, for example one added by mistake. Only the member who added the item or a flat admin may do it, otherwise 403 not_owner; unknown id gives item_not_found. It cannot be undone and nobody is notified. To only tick an item off, use shopping_update; to wipe all bought items at once, use shopping_clear_bought. Returns { deleted: true }.',
    route: 'DELETE /shopping/{id}',
    confirm: () => 'Remove this item from the shopping list?',
    input: z.strictObject({
      id: uuid.describe('Id of the shopping item to delete, from shopping_list.'),
    }),
  }),
  defineTool({
    name: 'shopping_clear_bought',
    title: 'Clear bought items (admin)',
    description:
      "Permanently delete all bought items of the flat's shopping list in one step, leaving open items untouched. Flat admins only, otherwise 403 not_admin. It cannot be undone and nobody is notified. Use it to tidy up the bought history; to delete one item use shopping_delete. Rate limited (too_many_requests with retry_after_s). Returns { deleted: <number of items removed> }.",
    route: 'DELETE /shopping',
    confirm: () => 'Remove every bought item from the shopping list?',
    input: z.strictObject({}),
  }),
];
