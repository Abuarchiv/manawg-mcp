import { z } from 'zod';
import { defineTool } from './define.js';
import { isoDateTime, uuid } from './fields.js';

const units = z.enum(['piece', 'litre', 'kilogram', 'roll', 'pack']);
const categories = z.enum(['bathroom', 'kitchen', 'cleaning', 'other']);
const itemName = z.string().trim().min(1).max(120);
const MAX_STOCK = 9999;
// Quantities and thresholds share the app's bounds: 0 to 9999 in steps of 0.01.
const stock = z.number().multipleOf(0.01).min(0).max(MAX_STOCK);

const editFields = ['name', 'quantityDelta', 'quantity', 'threshold', 'unit', 'category'] as const;

export const supplyTools = [
  defineTool({
    name: 'supply_list',
    title: 'List supplies',
    description:
      "List the flat's tracked household stock, such as toilet paper or detergent; an item is low when quantity <= threshold. Use it for item ids and before supply_add to avoid a duplicate. For what is to be bought, use shopping_list.",
    route: 'GET /inventory',
    input: z.strictObject({}),
  }),
  defineTool({
    name: 'supply_add',
    title: 'Add a supply item',
    description:
      'Start tracking a new household product. For a product already tracked, use supply_update or supply_consume; names are unique per flat, ignoring case. If quantity is at or below threshold, as with the defaults, the item also goes onto the shopping list. Nobody is notified.',
    route: 'POST /inventory',
    input: z.strictObject({
      name: itemName.describe('Product name, for example "Toilet paper".'),
      quantity: stock.default(0).describe('Stock on hand, counted in unit.'),
      unit: units.default('piece').describe('Unit in which quantity and threshold are counted.'),
      threshold: stock
        .default(1)
        .describe('Stock level, in unit, at or below which the item counts as low.'),
      category: categories.default('other').describe('Group the item is listed under.'),
    }),
  }),
  defineTool({
    name: 'supply_update',
    title: 'Update a supply item',
    description:
      'Restock, recount or edit a supply item; for everyday use of whole units, use supply_consume, which also alerts flatmates when stock runs low. quantityDelta adds or subtracts; quantity sets a counted total and needs expectedQuantity and expectedUpdatedAt from supply_list. Falling to the threshold adds it to the shopping list without an alert.',
    route: 'PATCH /inventory/{id}',
    input: z
      .strictObject({
        id: uuid.describe('Item id from supply_list.'),
        name: itemName.optional().describe('New name, not used by another item; omit to keep it.'),
        quantityDelta: z
          .number()
          .multipleOf(0.01)
          .min(-MAX_STOCK)
          .max(MAX_STOCK)
          .optional()
          .describe(
            'Change in the item unit, positive to restock; the result stays within 0 to 9999; not together with quantity.',
          ),
        quantity: stock
          .optional()
          .describe('Counted total in the item unit; not together with quantityDelta.'),
        expectedQuantity: stock
          .optional()
          .describe("The item's quantity from supply_list, needed with quantity."),
        expectedUpdatedAt: isoDateTime
          .optional()
          .describe(
            "The item's updatedAt from supply_list, needed with quantity; a change since then rejects the update.",
          ),
        threshold: stock.optional().describe('New low level in the item unit; omit to keep it.'),
        unit: units.optional().describe('New unit; the stored numbers are not converted.'),
        category: categories.optional().describe('New group; omit to keep it.'),
      })
      .refine((input) => editFields.some((field) => input[field] !== undefined), {
        message: 'Send at least one field to change',
        path: ['name'],
      })
      .refine(
        (input) =>
          input.quantity === undefined ||
          (input.expectedQuantity !== undefined && input.expectedUpdatedAt !== undefined),
        {
          message: 'quantity needs expectedQuantity and expectedUpdatedAt',
          path: ['quantity'],
        },
      )
      .refine((input) => input.quantity === undefined || input.quantityDelta === undefined, {
        message: 'Send only one of quantity and quantityDelta',
        path: ['quantityDelta'],
      }),
  }),
  defineTool({
    name: 'supply_consume',
    title: 'Use up supplies',
    description:
      'Record that whole units of a supply item were used up; stock stops at 0. To restock, recount or use a fraction, use supply_update. When this use makes the item low, it goes onto the shopping list and other flatmates are notified according to their settings. To correct a mistake, add the units back with supply_update.',
    route: 'POST /inventory/{id}/consume',
    input: z.strictObject({
      id: uuid.describe('Item id from supply_list.'),
      delta: z
        .number()
        .int()
        .min(-100)
        .max(-1)
        .describe('Units used in the item unit, as a negative number such as -1.'),
    }),
  }),
  defineTool({
    name: 'supply_delete',
    title: 'Delete a supply item',
    description:
      'Delete a supply item and its usage history for good, for a product the flat no longer tracks. To record use, call supply_consume; to rename or correct it, supply_update. Any flatmate may do it. Entries already on the shopping list stay.',
    route: 'DELETE /inventory/{id}',
    confirm: () => 'Delete this supply item?',
    input: z.strictObject({
      id: uuid.describe('Item id from supply_list.'),
    }),
  }),
];
