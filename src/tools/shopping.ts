import { z } from 'zod';
import { defineTool } from './define.js';
import { isoDateTime, uuid } from './fields.js';

const itemName = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .describe('Item name as shown on the list, for example "Oat milk".');
const quantity = z
  .string()
  .trim()
  .max(40)
  .optional()
  .describe('Free-text amount such as "2" or "1 kg"; omit or leave empty for none.');
const expectedUpdatedAt = isoDateTime.describe(
  "The item's updatedAt, unchanged from shopping_list.",
);
const expectedBoughtAt = isoDateTime
  .nullable()
  .describe("The item's boughtAt, unchanged from shopping_list; null if it is still open.");

export const shoppingTools = [
  defineTool({
    name: 'shopping_list',
    title: 'List shopping items',
    description:
      'List the shared shopping list: open items (oldest first), then recently bought ones (newest first). Call it before shopping_add to spot an open duplicate, and before shopping_update or shopping_delete to get the item id; shopping_update also needs its updatedAt and boughtAt.',
    route: 'GET /shopping',
    input: z.strictObject({}),
  }),
  defineTool({
    name: 'shopping_add',
    title: 'Add a shopping item',
    description:
      'Add one item to the shared shopping list. To tick off or change an item already there, use shopping_update. Flatmates who allow shopping notifications get a push, even with bought true. An open item with the same name is rejected, so check shopping_list first.',
    route: 'POST /shopping',
    input: z.strictObject({
      name: itemName,
      quantity,
      bought: z
        .boolean()
        .default(false)
        .describe(
          'true files the item as already bought by you; omit it for something still to buy.',
        ),
    }),
  }),
  defineTool({
    name: 'shopping_update',
    title: 'Tick off or edit a shopping item',
    description:
      'Tick off an item (bought true), reopen it (bought false), or change its name or quantity; send only what changes. Read shopping_list first and pass updatedAt and boughtAt unchanged. Ticking off records you as the buyer. Reopening or renaming fails if another open item has that name. Nobody is notified.',
    route: 'PATCH /shopping/{id}',
    input: z
      .strictObject({
        id: uuid.describe('Item id from shopping_list.'),
        bought: z
          .boolean()
          .optional()
          .describe('true ticks the item off, false reopens it; omit to leave it.'),
        name: itemName.optional().describe('New item name; omit to keep the current one.'),
        quantity: z
          .string()
          .trim()
          .max(40)
          .nullable()
          .optional()
          .describe(
            'New free-text amount such as "1 kg"; null or empty clears it, omit to keep it.',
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
    title: 'Delete a shopping item',
    description:
      'Delete one shopping item, open or bought, for example one added by mistake. To tick it off instead, use shopping_update; to remove all bought items, use shopping_clear_bought. Only whoever added it or a flat admin may do this. It cannot be undone and nobody is notified.',
    route: 'DELETE /shopping/{id}',
    confirm: () => 'Remove this item from the shopping list?',
    input: z.strictObject({
      id: uuid.describe('Item id from shopping_list.'),
    }),
  }),
  defineTool({
    name: 'shopping_clear_bought',
    title: 'Delete all bought items (admin)',
    description:
      'Delete all bought items from the shopping list at once; open items stay. Use shopping_delete to remove a single item. Flat admins only. It cannot be undone and nobody is notified.',
    route: 'DELETE /shopping',
    confirm: () => 'Remove every bought item from the shopping list?',
    input: z.strictObject({}),
  }),
  defineTool({
    name: 'shopping_trip_announce',
    title: 'Announce a shopping trip',
    description:
      'Tell the flatmates by push that the caller is going shopping, so they can add to the list. Only on explicit request. Refused when nothing on the list is open, when the caller lives alone, and within 2 hours of their last announcement that reached someone. Returns how many pushes were sent.',
    route: 'POST /shopping/trip',
    confirm: () => 'Tell your flatmates by push that you are going shopping?',
    input: z.strictObject({}),
  }),
];
