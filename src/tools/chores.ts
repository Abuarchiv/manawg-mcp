import { z } from 'zod';
import { defineTool } from './define.js';
import { isoDateTime, uuid } from './fields.js';

const recurrenceType = z.enum(['days', 'months']);
const choreTitle = z.string().trim().min(1).max(120);
const intervalDays = z.number().int().min(1).max(365);
const scheduleMode = z.enum(['floating', 'fixed']);
const choreNotes = z.string().trim().max(300);
const choreEffort = z.number().int().min(1).max(3);
/** The app rejects due dates outside these years. */
const dueDate = isoDateTime.refine((value) => {
  const year = new Date(value).getUTCFullYear();
  return year >= 1900 && year <= 2200;
}, 'The year must be 1900..2200.');

const scheduleModeText =
  'floating moves the rhythm to the completion day when a round is done late, fixed keeps the weekday or day of the month';

const MAX_INTERVAL_MONTHS = 60;

/** The app caps the interval at 60 when the unit is months, 365 when it is days. */
const intervalFitsUnit = {
  check: (input: { intervalDays?: number; recurrenceType?: 'days' | 'months' }) =>
    input.recurrenceType !== 'months' ||
    input.intervalDays === undefined ||
    input.intervalDays <= MAX_INTERVAL_MONTHS,
  issue: {
    message: `intervalDays is at most ${MAX_INTERVAL_MONTHS} when recurrenceType is months`,
    path: ['intervalDays'],
  },
};

export const choreTools = [
  defineTool({
    name: 'chore_list',
    title: 'List chores',
    description:
      "List the flat's recurring chores, soonest due first, with completions per member this month. Use it to see who is due, to find chore ids and before chore_complete or chore_skip, which take nextDueAt and assignedMemberId from here. For one chore by id use chore_get.",
    route: 'GET /chores',
    input: z.strictObject({}),
  }),
  defineTool({
    name: 'chore_get',
    title: 'Get a chore',
    description:
      'Read one chore by id: schedule, assignee, notes and effort. Use it when you already have the id, for example to get updatedAt before chore_update. Use chore_list to find ids, see all chores or see who last completed one.',
    route: 'GET /chores/{id}',
    input: z.strictObject({
      id: uuid.describe('Id of the chore, from chore_list.'),
    }),
  }),
  defineTool({
    name: 'chore_create',
    title: 'Create a chore',
    description:
      'Add a recurring chore. Use it for a task that repeats; to change an existing one use chore_update, to record one as done use chore_complete. If the chore is assigned to someone other than the caller and due within 24 hours, that member gets a push notification.',
    route: 'POST /chores',
    input: z
      .strictObject({
        title: choreTitle.describe('Short name of the chore, e.g. "Bathroom".'),
        nextDueAt: dueDate
          .optional()
          .describe('First due date and time with offset; omit for one interval from now.'),
        assignedMemberId: uuid
          .nullable()
          .optional()
          .describe('Member who does the first round, from flat_get; omit or null for nobody.'),
        intervalDays: intervalDays
          .optional()
          .describe(
            'Repeat interval in days, or in months when recurrenceType is months (then at most 60); omit for 7.',
          ),
        recurrenceType: recurrenceType.optional().describe('Unit of intervalDays; omit for days.'),
        scheduleMode: scheduleMode.optional().describe(`${scheduleModeText}; omit for floating.`),
        notes: choreNotes
          .nullable()
          .optional()
          .describe('What counts as done, e.g. "Floor, toilet and sink"; omit or null for none.'),
        effort: choreEffort
          .optional()
          .describe('From 1 (quick) to 3 (heavy), used to balance the rotation; omit for 1.'),
      })
      .refine(intervalFitsUnit.check, intervalFitsUnit.issue),
  }),
  defineTool({
    name: 'chore_update',
    title: 'Edit a chore',
    description:
      'Change a chore; send only the fields to change. To record it as done use chore_complete; to ask flatmates to take a chore over, use post_create with choreId. A new assignee closes an open swap request and, if not the caller and the chore is due within 24 hours, gets a push notification.',
    route: 'PATCH /chores/{id}',
    input: z
      .strictObject({
        id: uuid.describe('Id of the chore, from chore_list.'),
        title: choreTitle.optional().describe('New name; omit to keep it.'),
        assignedMemberId: uuid
          .nullable()
          .optional()
          .describe('New assignee, from flat_get; null removes the assignment, omit to keep it.'),
        nextDueAt: dueDate
          .optional()
          .describe('New due date and time with offset; omit to keep it.'),
        intervalDays: intervalDays
          .optional()
          .describe(
            'New interval in days, or in months for a monthly chore (at most 60); omit to keep it.',
          ),
        recurrenceType: recurrenceType
          .optional()
          .describe('New unit of intervalDays; omit to keep it.'),
        scheduleMode: scheduleMode.optional().describe(`${scheduleModeText}; omit to keep it.`),
        notes: choreNotes
          .nullable()
          .optional()
          .describe('What counts as done; null or an empty text clears it, omit to keep it.'),
        effort: choreEffort
          .optional()
          .describe('From 1 (quick) to 3 (heavy), used to balance the rotation; omit to keep it.'),
        expectedUpdatedAt: isoDateTime
          .optional()
          .describe(
            'updatedAt from chore_get or chore_list, so a newer edit is not overwritten; omit to skip the check.',
          ),
      })
      .refine(intervalFitsUnit.check, intervalFitsUnit.issue),
  }),
  defineTool({
    name: 'chore_complete',
    title: 'Complete a chore',
    description:
      'Mark the current round done by the caller: the next due date is set and the chore rotates, skipping absent members. Pass nextDueAt and assignedMemberId from chore_list; on chore_occurrence_changed, read again and check it is still due. Closes an open swap request. Returns completion and chore for chore_complete_undo.',
    route: 'POST /chores/{id}/complete',
    output: z.looseObject({
      chore: z.looseObject({ id: z.string() }),
      completion: z
        .looseObject({
          id: z.string(),
          previous: z.looseObject({
            nextDueAt: z.string(),
            assignedMemberId: z.string().nullable(),
            anchorAt: z.string(),
          }),
        })
        .optional(),
    }),
    effect: 'update',
    input: z.strictObject({
      id: uuid.describe('Id of the chore, from chore_list.'),
      expectedNextDueAt: isoDateTime.describe('nextDueAt of the chore from chore_list, unchanged.'),
      expectedAssignedMemberId: uuid
        .nullable()
        .describe(
          'assignedMemberId of the chore from chore_list, unchanged; null if nobody is assigned.',
        ),
    }),
  }),
  defineTool({
    name: 'chore_skip',
    title: 'Skip a chore round',
    description:
      'Move a chore to its next due date and assignee without crediting anyone, for example during holidays. Use it when nobody will do this round, otherwise chore_complete. Pass nextDueAt and assignedMemberId from chore_list; if they changed, check before skipping. Closes an open swap request. There is no undo.',
    route: 'POST /chores/{id}/skip',
    effect: 'update',
    input: z.strictObject({
      id: uuid.describe('Id of the chore, from chore_list.'),
      expectedNextDueAt: isoDateTime.describe('nextDueAt of the chore from chore_list, unchanged.'),
      expectedAssignedMemberId: uuid
        .nullable()
        .describe(
          'assignedMemberId of the chore from chore_list, unchanged; null if nobody is assigned.',
        ),
    }),
  }),
  defineTool({
    name: 'chore_restart',
    title: 'Reschedule overdue chores',
    description:
      "Give overdue chores new due dates in one call without crediting anyone, for example after a holiday. Only chores due before today move; each new date must lie between today and 6 days ahead in the flat's time zone. A chore done or edited meanwhile is skipped. For a single round use chore_skip. Returns moved and skipped ids.",
    route: 'POST /chores/restart',
    effect: 'update',
    idempotent: true,
    input: z.strictObject({
      chores: z
        .array(
          z.strictObject({
            id: uuid.describe('Id of an overdue chore, from chore_list.'),
            expectedNextDueAt: isoDateTime.describe(
              'nextDueAt of the chore from chore_list, unchanged.',
            ),
            nextDueAt: isoDateTime.describe('New due time, today to 6 days ahead.'),
          }),
        )
        .min(1)
        .max(100)
        .describe('Chores to move, each with its new due time.'),
    }),
  }),
  defineTool({
    name: 'chore_remind',
    title: 'Remind a flatmate of an overdue chore',
    description:
      "Push the member assigned to an overdue chore, only on explicit request. Not for the caller's own chores; once per chore and day for the whole flat. Refused while the assignee is away, has chore pushes off or no push set up, or is in quiet hours. Returns whether the push was delivered.",
    route: 'POST /chores/{id}/remind',
    confirm: () => 'Send the flatmate a push about this overdue chore?',
    input: z.strictObject({
      id: uuid.describe('Id of an overdue chore, from chore_list.'),
    }),
  }),
  defineTool({
    name: 'chore_complete_undo',
    title: 'Undo a chore completion',
    description:
      "Take back the caller's own latest completion, restoring due date, assignee and swap request. Use it for a mistaken chore_complete; for other changes use chore_update. Only works within a day of that completion (2 minutes before ManaWG 0.8.0) and while its due date and assignee are unchanged. Pass completion and chore values from the chore_complete response unchanged.",
    route: 'POST /chores/{id}/complete/undo',
    effect: 'delete',
    input: z.strictObject({
      id: uuid.describe('chore.id from the chore_complete response.'),
      completionId: uuid.describe('completion.id from the chore_complete response.'),
      previous: z
        .strictObject({
          nextDueAt: isoDateTime.describe(
            'completion.previous.nextDueAt from the chore_complete response.',
          ),
          assignedMemberId: uuid
            .nullable()
            .describe(
              'completion.previous.assignedMemberId from the chore_complete response; may be null.',
            ),
          anchorAt: isoDateTime.describe(
            'completion.previous.anchorAt from the chore_complete response.',
          ),
        })
        .describe('completion.previous from the chore_complete response, unchanged.'),
      expectedNextDueAt: isoDateTime.describe('chore.nextDueAt from the chore_complete response.'),
      expectedAssignedMemberId: uuid
        .nullable()
        .describe('chore.assignedMemberId from the chore_complete response; may be null.'),
    }),
  }),
  defineTool({
    name: 'chore_delete',
    title: 'Delete a chore',
    description:
      'Delete a chore and its completion history for good. Use it only for a chore created by mistake or no longer needed; to reschedule or reassign use chore_update, to skip one round chore_skip. Admins only. Closes an open swap request. Read chore_list first for the id.',
    route: 'DELETE /chores/{id}',
    confirm: () => 'Delete this chore for the whole flat? This cannot be undone.',
    input: z.strictObject({
      id: uuid.describe('Id of the chore, from chore_list.'),
    }),
  }),
];
