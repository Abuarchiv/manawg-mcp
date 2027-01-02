import { z } from 'zod';
import { defineTool } from './define.js';
import { isoDate, isoDateTime, uuid } from './fields.js';

/** The app rejects dates outside these years as typos (0026, 20266). */
function yearInRange(value: string): boolean {
  const year = new Date(value).getUTCFullYear();
  return year >= 1900 && year <= 2200;
}

const yearMessage = 'The year must be 1900..2200.';
const dateTime = isoDateTime.refine(yearInRange, yearMessage);
const when = z.union([isoDate, isoDateTime]).refine(yearInRange, yearMessage);
const eventTitle = z.string().trim().min(1).max(200);
const eventDescription = z.string().trim().max(2000);
const eventLocation = z.string().trim().max(200);
const eventRecurrence = z.string().trim().max(40_000);
const absenceReason = z.string().trim().max(120).nullable();

const HOUR_MS = 3_600_000;

/**
 * The app parses a bare date as midnight UTC. Flats live between UTC+14 and UTC-12, so the day is
 * widened to hold it in every time zone; events of the days next to it may come along.
 */
function wholeDay(value: string, edge: 'from' | 'to'): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const midnight = Date.parse(value);
  // The app refuses a window outside 1900..2200.
  return new Date(
    edge === 'from'
      ? Math.max(midnight - 14 * HOUR_MS, Date.UTC(1900, 0, 1))
      : Math.min(midnight + 36 * HOUR_MS, Date.UTC(2201, 0, 1)) - 1,
  ).toISOString();
}

/**
 * Without a window the app returns every event, oldest first: a long history would push the
 * upcoming ones out of the answer. An all-day event of today starts at midnight UTC, up to 36 hours ago
 * in the west; the app's last year is 2200.
 */
function upcoming() {
  return {
    from: new Date(Date.now() - 36 * HOUR_MS).toISOString(),
    to: '2200-12-31T23:59:59.999Z',
  };
}

const occurrenceStartsAt = dateTime.describe(
  "Start of that date as the series produces it, from the event's startsAt and rule: same clock time in the flat's time zone, or T00:00:00Z if all-day.",
);

export const calendarTools = [
  defineTool({
    name: 'event_list',
    title: 'List events',
    description:
      "List the flat's calendar events by start; a repeating event appears once with its rule, not as single dates. Use it to see what is planned or find an event id; event_get reads one known event. Without from and to it lists everything from the past day on; send both for another window, such as past events. Dates can bring events of the day before or after: check each startsAt in the flat's time zone. With more than 1000 matches it fails, so narrow the window.",
    route: 'GET /events',
    input: z
      .strictObject({
        from: when
          .optional()
          .describe(
            'Window start as a date or datetime with offset; omit together with to for everything from the past day on.',
          ),
        to: when
          .optional()
          .describe('Window end as a date (the whole day counts) or a datetime with offset.'),
      })
      .refine((input) => (input.from === undefined) === (input.to === undefined), {
        message: 'Send from and to together, or neither',
        path: ['from'],
      }),
    query: ({ from, to }) =>
      from && to ? { from: wholeDay(from, 'from'), to: wholeDay(to, 'to') } : upcoming(),
  }),
  defineTool({
    name: 'event_get',
    title: 'Get an event',
    description:
      'Read one calendar event by id. Use it for the current state before changing it: pass its updatedAt as expectedUpdatedAt to event_update or event_occurrence_update, and keep its recurrence exclusions when rewriting the rule. To find an event or its id use event_list.',
    route: 'GET /events/{id}',
    input: z.strictObject({
      id: uuid.describe('Event id from event_list.'),
    }),
  }),
  defineTool({
    name: 'event_create',
    title: 'Create an event',
    description:
      'Add a one-off or repeating event to the flat calendar. Use event_update to change an existing event, and absence_create when a flatmate is away. The other flatmates are notified. Calling it twice creates two events.',
    route: 'POST /events',
    input: z.strictObject({
      title: eventTitle.describe('Short name, shown in the calendar and the notification.'),
      startsAt: dateTime.describe(
        'Start with offset, e.g. 2026-12-05T19:00:00+01:00; for an all-day event only the date counts.',
      ),
      description: eventDescription.optional().describe('Longer details; omit for none.'),
      endsAt: dateTime
        .nullable()
        .optional()
        .describe('End with offset, not before startsAt; omit or null for none.'),
      allDay: z.boolean().default(false).describe('True for a whole-day event without clock time.'),
      location: eventLocation
        .optional()
        .describe('Place, such as a room or an address; omit for none.'),
      recurrence: eventRecurrence
        .optional()
        .describe(
          'Repeat rule such as "FREQ=WEEKLY;BYDAY=MO,TH;COUNT=10": FREQ DAILY to YEARLY, optional INTERVAL 1..365, BYDAY (weekly only), COUNT 1..366, UNTIL; omit for a one-off.',
        ),
    }),
  }),
  defineTool({
    name: 'event_update',
    title: 'Edit an event',
    description:
      'Change an event or a whole series; only the fields you send change, and a start past the stored end needs endsAt. For one date of a series use event_occurrence_update. Creator or admin only. Flatmates are notified when the start or all-day setting of an upcoming or repeating event changes. Read event_get first and pass updatedAt as expectedUpdatedAt.',
    route: 'PATCH /events/{id}',
    input: z.strictObject({
      id: uuid.describe('Event id from event_list.'),
      title: eventTitle.optional().describe('New title; omit to keep it.'),
      description: eventDescription
        .nullable()
        .optional()
        .describe('New details; null clears them, omit to keep them.'),
      startsAt: dateTime
        .optional()
        .describe('New start with offset; for an all-day event only the date counts.'),
      endsAt: dateTime
        .nullable()
        .optional()
        .describe('New end with offset, not before the start; null removes it, omit to keep it.'),
      allDay: z
        .boolean()
        .optional()
        .describe(
          "Switches between all-day and timed; without new dates, switching to all-day keeps the dates of the flat's time zone.",
        ),
      location: eventLocation
        .nullable()
        .optional()
        .describe('New place; null clears it, omit to keep it.'),
      recurrence: eventRecurrence
        .nullable()
        .optional()
        .describe(
          'New rule as in event_create, null for a one-off; keep its EXDATE list of cancelled dates (when startsAt moves the series, send it with those times moved) or they come back.',
        ),
      expectedUpdatedAt: isoDateTime
        .optional()
        .describe(
          'The updatedAt from event_get; the edit applies only if the event is unchanged since.',
        ),
    }),
  }),
  defineTool({
    name: 'event_delete',
    title: 'Delete an event',
    description:
      'Delete an event, or a whole series, for good. To drop only one date use event_occurrence_cancel; to move or rename use event_update. Creator or admin only. There is no undo. Flatmates are notified when the event is upcoming or repeating.',
    route: 'DELETE /events/{id}',
    confirm: () => 'Delete this event, with all its occurrences if it repeats?',
    input: z.strictObject({
      id: uuid.describe('Event id from event_list.'),
    }),
  }),
  defineTool({
    name: 'event_occurrence_update',
    title: 'Edit one occurrence',
    description:
      'Replace one date of a repeating event with a new one-off event; the rest of the series stays. Use event_update for the whole series, event_occurrence_cancel to drop a date. Creator or admin only. Fields you omit are not copied from the series. Flatmates are notified if an upcoming date gets a new start or all-day setting.',
    route: 'POST /events/{id}/occurrence',
    effect: 'update',
    body: ({ id: _id, ...input }) => ({ action: 'detach', ...input }),
    input: z.strictObject({
      id: uuid.describe('Id of the repeating event, from event_list.'),
      occurrenceStartsAt,
      title: eventTitle.describe('Title of the new one-off event.'),
      startsAt: dateTime.describe(
        'New start with offset; repeat occurrenceStartsAt to keep the time.',
      ),
      endsAt: dateTime
        .nullable()
        .optional()
        .describe('End of the new event, not before startsAt; omit or null for none.'),
      allDay: z.boolean().optional().describe('True for a whole-day event; omitted means timed.'),
      location: eventLocation
        .nullable()
        .optional()
        .describe('Place of the new event; omit or null for none.'),
      description: eventDescription
        .nullable()
        .optional()
        .describe('Details of the new event; omit or null for none.'),
      expectedUpdatedAt: isoDateTime
        .optional()
        .describe('The updatedAt from event_get; applies only if the series is unchanged since.'),
    }),
  }),
  defineTool({
    name: 'event_occurrence_cancel',
    title: 'Cancel one occurrence',
    description:
      'Skip one date of a repeating event for good; the rest of the series stays. To delete the whole series use event_delete, to move one date use event_occurrence_update. Creator or admin only. There is no undo. Flatmates are notified when the date is ahead.',
    route: 'POST /events/{id}/occurrence',
    effect: 'delete',
    body: (input) => ({ action: 'cancel', occurrenceStartsAt: input.occurrenceStartsAt }),
    confirm: () => 'Cancel this one occurrence of the event?',
    input: z.strictObject({
      id: uuid.describe('Id of the repeating event, from event_list.'),
      occurrenceStartsAt,
    }),
  }),
  defineTool({
    name: 'absence_list',
    title: 'List absences',
    description:
      'List the current and upcoming absences of flatmates, by start date. Use it to see who is away or to get the id for absence_update or absence_delete; use event_list for calendar events.',
    route: 'GET /absences',
    input: z.strictObject({}),
  }),
  defineTool({
    name: 'absence_create',
    title: 'Record an absence',
    description:
      'Record that a flatmate is away for a range of days; chore rotation passes over them and their chore reminders pause. Use event_create for events and absence_update to change a recorded absence. Recording for someone else is admin only. Ranges of one flatmate must not overlap, so check absence_list first.',
    route: 'POST /absences',
    input: z.strictObject({
      memberId: uuid.describe("The absent flatmate's member id from flat_get."),
      startDate: dateTime.describe(
        "First day as a datetime with offset; only its day in the flat's time zone counts.",
      ),
      endDate: dateTime.describe(
        "Last day, inclusive, as a datetime with offset not before startDate; only its day in the flat's time zone counts.",
      ),
      reason: absenceReason
        .optional()
        .describe('Short reason such as "Holiday"; omit or null for none.'),
    }),
  }),
  defineTool({
    name: 'absence_update',
    title: 'Edit an absence',
    description:
      'Replace the days and the reason of an absence, for example when a trip gets longer. Use absence_delete when it is off, and absence_create for another trip. Only the absent flatmate or an admin may do it. Ranges of one flatmate must not overlap. Read absence_list first and send the values that stay the same again.',
    route: 'PATCH /absences/{id}',
    idempotent: true,
    input: z.strictObject({
      id: uuid.describe('Absence id from absence_list.'),
      startDate: dateTime.describe(
        "First day as a datetime with offset; only its day in the flat's time zone counts.",
      ),
      endDate: dateTime.describe(
        "Last day, inclusive, as a datetime with offset not before startDate; only its day in the flat's time zone counts.",
      ),
      // Required, because the app clears a reason it is not sent.
      reason: absenceReason.describe('The reason from now on; null clears it.'),
    }),
  }),
  defineTool({
    name: 'absence_delete',
    title: 'Delete an absence',
    description:
      'Delete one absence, for example when a trip is off; to change its days or reason use absence_update. Only the absent flatmate or an admin may do it. There is no undo, but absence_create can record it again.',
    route: 'DELETE /absences/{id}',
    confirm: () => 'Delete this absence?',
    input: z.strictObject({
      id: uuid.describe('Absence id from absence_list.'),
    }),
  }),
  defineTool({
    name: 'absence_handover',
    title: 'Hand over chores during an absence',
    description:
      "Give the caller's chores that fall due during one of their own absences to flatmates, chore by chore. Use it after absence_create; other reassignments go through chore_update. Skips chores not with the caller or not due in that absence, and recipients who are away or moved out. Closes open swap requests; a chore due within a day pushes its new assignee.",
    route: 'POST /absences/{id}/handover',
    effect: 'update',
    idempotent: true,
    input: z.strictObject({
      id: uuid.describe("Id of the caller's own absence, from absence_list."),
      handovers: z
        .array(
          z.strictObject({
            choreId: uuid.describe('Chore id from chore_list.'),
            toMemberId: uuid.describe('Flatmate who takes it over, from flat_get.'),
          }),
        )
        .min(1)
        .max(100)
        .describe('Which flatmate takes over which chore.'),
    }),
  }),
  defineTool({
    name: 'calendar_feed_get',
    title: 'Get the calendar feed',
    description:
      "Read the caller's own calendar feed, a URL that shows the flat's events in a calendar app; subscription null means none is active, so use calendar_feed_create. To read the events themselves use event_list. The URL contains a secret token: show it to the user only.",
    route: 'GET /calendar-subscription',
    input: z.strictObject({}),
  }),
  defineTool({
    name: 'calendar_feed_create',
    title: 'Create the calendar feed',
    description:
      "Create the caller's own calendar feed URL for the flat's events; an active feed is returned unchanged. To replace a leaked URL, call calendar_feed_revoke first, then this. The URL contains a secret token: show it to the user only.",
    route: 'POST /calendar-subscription',
    idempotent: true,
    input: z.strictObject({}),
  }),
  defineTool({
    name: 'calendar_feed_revoke',
    title: 'Revoke the calendar feed',
    description:
      "Switch off the caller's own calendar feed: calendar apps using the URL stop updating, and the URL never works again. For a new URL call calendar_feed_create afterwards. Other flatmates' feeds and the events are not affected.",
    route: 'DELETE /calendar-subscription',
    confirm: () => 'Turn off the calendar feed? Calendars that use it stop updating.',
    input: z.strictObject({}),
  }),
];
