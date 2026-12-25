import { z } from 'zod';
import { defineTool } from './define.js';
import { isoDateTime, uuid } from './fields.js';

/** The app rejects dates outside these years as typos (0026, 20266). */
function yearInRange(value: string): boolean {
  const year = new Date(value).getUTCFullYear();
  return year >= 1900 && year <= 2200;
}

const yearMessage = 'The year must be 1900..2200.';
const dateTime = isoDateTime.refine(yearInRange, yearMessage);
const when = z
  .union([z.iso.date(), z.iso.datetime({ offset: true })])
  .refine(yearInRange, yearMessage);
const eventTitle = z.string().trim().min(1).max(200);
const eventDescription = z.string().trim().max(2000);
const eventLocation = z.string().trim().max(200);
const eventRecurrence = z.string().trim().max(200);

/** The app parses a bare date as midnight UTC, which would drop events later that day. */
function endOfBareDate(value: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T23:59:59.999Z` : value;
}

const occurrenceStartsAt = dateTime.describe(
  'Start of the occurrence, ISO 8601 with offset, exactly as the series produces it: the event startsAt moved to that date by its recurrence rule, same Berlin time of day. For an all-day event send the date at T00:00:00Z. A date the series does not produce gives 404 occurrence_not_found.',
);

export const calendarTools = [
  defineTool({
    name: 'event_list',
    title: 'Read calendar events',
    description:
      'List the flat calendar events, optionally inside a time window, ordered by start. Use it to see what is planned or to find an event id; use event_get when you already have the id, and calendar_feed_get for the feed URL that adds the calendar to a calendar app. A recurring event comes back once with its recurrence rule, not expanded into single dates. Send from and to together to limit the window; without them all events are returned. More than 1000 matches fail with 503 events_window_too_large, so narrow the window. Each event has id, title, description, startsAt, endsAt, allDay, location, recurrence, createdByMemberId and updatedAt.',
    route: 'GET /events',
    input: z
      .strictObject({
        from: when
          .optional()
          .describe('Window start: a date (2026-12-01) or an ISO 8601 datetime with offset.'),
        to: when
          .optional()
          .describe(
            'Window end: a date or an ISO 8601 datetime with offset. A bare date covers that whole day (sent as 23:59:59.999 UTC).',
          ),
      })
      .refine((input) => (input.from === undefined) === (input.to === undefined), {
        message: 'Send from and to together, or neither',
        path: ['from'],
      }),
    query: (input) => ({ from: input.from, to: input.to && endOfBareDate(input.to) }),
  }),
  defineTool({
    name: 'event_get',
    title: 'Read a calendar event',
    description:
      'Fetch one calendar event with all its fields, including updatedAt, the version token event_update takes as expectedUpdatedAt. Use it when you have an event id and want its current state, for example before editing; use event_list to browse or find events. An id that is not in this flat fails with 404 event_not_found.',
    route: 'GET /events/{id}',
    input: z.strictObject({
      id: uuid.describe('Id of the event, from event_list or event_create.'),
    }),
  }),
  defineTool({
    name: 'event_create',
    title: 'Create a calendar event',
    description:
      'Add a new event, one-off or repeating, to the flat calendar. Use it for something new; use event_update to change an existing event, and absence_create instead when a member is away. Not idempotent: calling it twice creates two events. The other flat members are notified about the new event, not the caller. An endsAt before startsAt fails with ends_before_start. Returns the created event with its id and a warning that is null unless the push delivery could not be confirmed.',
    route: 'POST /events',
    input: z.strictObject({
      title: eventTitle.describe(
        'Short name of the event, shown in the calendar and the notification.',
      ),
      startsAt: dateTime.describe(
        'Start as ISO 8601 datetime with offset, for example 2026-12-05T19:00:00+01:00; the year must be 1900..2200. For an all-day event only the date counts: send the date at T00:00:00Z.',
      ),
      description: eventDescription.optional().describe('Optional longer details for the event.'),
      endsAt: dateTime
        .nullable()
        .optional()
        .describe(
          'Optional end as ISO 8601 datetime with offset, not before startsAt. Omit or send null for an event without an end time.',
        ),
      allDay: z
        .boolean()
        .default(false)
        .describe(
          'true for an event that lasts the whole day (no clock time), false for one at a specific time. Defaults to false.',
        ),
      location: eventLocation
        .optional()
        .describe('Optional place, for example "Kitchen" or an address.'),
      recurrence: eventRecurrence
        .optional()
        .describe(
          'Repeat rule, an RFC 5545 subset with parts separated by ";", for example "FREQ=WEEKLY;BYDAY=MO,TH;COUNT=10". FREQ=DAILY|WEEKLY|MONTHLY|YEARLY is required; optional INTERVAL 1..365, BYDAY (MO..SU), COUNT 1..366, UNTIL. Anything else fails with recurrence_invalid.',
        ),
    }),
  }),
  defineTool({
    name: 'event_update',
    title: 'Edit a calendar event',
    description:
      'Change fields of an existing event; fields you leave out stay unchanged, and description, location, recurrence and endsAt can be cleared by sending null. Use event_create for a new event and event_delete to remove one. Only the event creator or a flat admin may edit it, otherwise 403 not_owner. For a recurring event the change applies to the whole series; use event_occurrence_update or event_occurrence_cancel for a single date. When the start or allDay changes and the event is still upcoming (or repeating), the other members are notified that it moved. Pass expectedUpdatedAt to guard against concurrent edits: if someone changed the event since, you get 409 event_changed, so read it again with event_get and decide. An endsAt before startsAt fails with ends_before_start. Returns the updated event.',
    route: 'PATCH /events/{id}',
    input: z.strictObject({
      id: uuid.describe('Id of the event to edit, from event_list or event_get.'),
      title: eventTitle.optional().describe('New title.'),
      description: eventDescription
        .nullable()
        .optional()
        .describe('New details. null clears them; omit to keep the current text.'),
      startsAt: dateTime
        .optional()
        .describe(
          'New start as ISO 8601 datetime with offset, year 1900..2200. For an all-day event only the date counts.',
        ),
      endsAt: dateTime
        .nullable()
        .optional()
        .describe(
          'New end as ISO 8601 datetime with offset, not before the start. null removes the end time.',
        ),
      allDay: z
        .boolean()
        .optional()
        .describe(
          'true to make it an all-day event, false for a timed one. Switching a timed event to all-day without new dates keeps its Berlin dates.',
        ),
      location: eventLocation
        .nullable()
        .optional()
        .describe('New place. null clears it; omit to keep it.'),
      recurrence: eventRecurrence
        .nullable()
        .optional()
        .describe('New repeat rule (format as in event_create). null makes it a one-off event.'),
      expectedUpdatedAt: isoDateTime
        .optional()
        .describe(
          'The updatedAt value you last read from event_get or event_list. When set, the edit only applies if the event is unchanged since; otherwise 409 event_changed.',
        ),
    }),
  }),
  defineTool({
    name: 'event_delete',
    title: 'Delete a calendar event',
    description:
      'Permanently delete a calendar event; there is no undo, so note the date and details first if they are still needed. For a recurring event the whole series is deleted; use event_occurrence_cancel to drop only one date. Use event_update instead to move or rename it. Only the event creator or a flat admin may delete it, otherwise 403 not_owner. When the event is still upcoming (or repeating), the other members are notified that it was cancelled. An unknown id fails with 404 event_not_found.',
    route: 'DELETE /events/{id}',
    confirm: () => 'Delete this event, with all its occurrences if it repeats?',
    input: z.strictObject({
      id: uuid.describe('Id of the event to delete, from event_list or event_get.'),
    }),
  }),
  defineTool({
    name: 'event_occurrence_update',
    title: 'Move or edit one occurrence',
    description:
      'Turn one date of a recurring event into its own one-off event with new details, such as another time or title; the series skips the original date and stays otherwise unchanged. To change the whole series use event_update, to drop one date use event_occurrence_cancel. Creator or admin only (403 not_owner). Members are notified when the date is ahead. Returns the series as event and the new one-off event as created.',
    route: 'POST /events/{id}/occurrence',
    effect: 'update',
    body: ({ id: _id, ...input }) => ({ action: 'detach', ...input }),
    input: z.strictObject({
      id: uuid.describe('Id of the recurring event, from event_list or event_get.'),
      occurrenceStartsAt,
      title: eventTitle.describe('Title of the new one-off event.'),
      startsAt: dateTime.describe(
        'Start of the new one-off event as ISO 8601 datetime with offset, year 1900..2200. Send occurrenceStartsAt to keep the time.',
      ),
      endsAt: dateTime
        .nullable()
        .optional()
        .describe('End of the new event, not before startsAt. Omit or null for none.'),
      allDay: z.boolean().optional().describe('true for an all-day event. Defaults to false.'),
      location: eventLocation
        .nullable()
        .optional()
        .describe('Place of the new event. Omit or null for none.'),
      description: eventDescription
        .nullable()
        .optional()
        .describe('Details of the new event. Omit or null for none.'),
      expectedUpdatedAt: isoDateTime
        .optional()
        .describe(
          'The updatedAt you last read from event_get. The change only applies if the series is unchanged since; otherwise 409 event_changed.',
        ),
    }),
  }),
  defineTool({
    name: 'event_occurrence_cancel',
    title: 'Cancel one occurrence',
    description:
      'Skip one date of a recurring event for good; the rest of the series stays. There is no undo. To delete the whole series use event_delete, to move one date use event_occurrence_update. Creator or admin only (403 not_owner). Members are notified when the date is ahead. Returns the updated series as event.',
    route: 'POST /events/{id}/occurrence',
    effect: 'delete',
    body: (input) => ({ action: 'cancel', occurrenceStartsAt: input.occurrenceStartsAt }),
    confirm: () => 'Cancel this one occurrence of the event?',
    input: z.strictObject({
      id: uuid.describe('Id of the recurring event, from event_list or event_get.'),
      occurrenceStartsAt,
    }),
  }),
  defineTool({
    name: 'absence_list',
    title: 'Read absences',
    description:
      'List the absences of flat members that are running or still ahead (an absence stays listed until its end date has passed, counted in Berlin time), ordered by start. Use it to see who is away; use event_list for flat calendar events, absence_create to record a new absence and absence_delete to remove one. Each entry has id, memberId, memberName, startDate, endDate (ISO 8601) and reason (text or null); the id is what absence_delete needs.',
    route: 'GET /absences',
    input: z.strictObject({}),
  }),
  defineTool({
    name: 'absence_create',
    title: 'Record an absence',
    description:
      'Record that a flat member is away for a date range, for example a holiday. Use it for a person being away; use event_create for a calendar entry that concerns the whole flat. Members can record their own absence; recording one for another member needs a flat admin, otherwise 403 not_owner. The memberId must belong to an active member of this flat. An endDate before startDate fails with date_range_invalid. An absence that overlaps another absence of the same member (by Berlin calendar day) fails with 409 absence_overlaps_existing. Returns the created absence with its id.',
    route: 'POST /absences',
    input: z.strictObject({
      memberId: uuid.describe(
        'Id of the absent member, from member_list or flat_get. Use your own member id unless you are a flat admin.',
      ),
      startDate: dateTime.describe(
        'First day of the absence as ISO 8601 datetime with offset, for example 2026-12-24T00:00:00+01:00. Only the Berlin calendar day counts.',
      ),
      endDate: dateTime.describe(
        'Last day of the absence, inclusive, as ISO 8601 datetime with offset, not before startDate. Only the Berlin calendar day counts.',
      ),
      reason: z
        .string()
        .trim()
        .max(120)
        .nullable()
        .optional()
        .describe('Optional free-text reason, for example "Holiday". Omit or send null for none.'),
    }),
  }),
  defineTool({
    name: 'absence_delete',
    title: 'Delete an absence',
    description:
      'Permanently remove one absence entry, for example when plans changed. There is no undo, but absence_create can record it again. Allowed for the absent member or a flat admin, otherwise 403 not_owner. An unknown id fails with 404 absence_not_found. Use absence_list to find the id.',
    route: 'DELETE /absences/{id}',
    confirm: () => 'Delete this absence?',
    input: z.strictObject({
      id: uuid.describe('Id of the absence to delete, from absence_list or absence_create.'),
    }),
  }),
  defineTool({
    name: 'calendar_feed_get',
    title: 'Read the calendar subscription',
    description:
      "Read the caller's own calendar feed subscription for the flat. Returns subscription { feedUrl, createdAt, updatedAt }, or subscription null when no feed is active; then call calendar_feed_create. Use it to give the user a URL to add to a calendar app; to list the events themselves use event_list. Read-only; any member may call it, and each member has their own feed. feedUrl contains a secret token that grants read access to the flat's events, so show it only to the user and never post it in chat, notes or logs.",
    route: 'GET /calendar-subscription',
    input: z.strictObject({}),
  }),
  defineTool({
    name: 'calendar_feed_create',
    title: 'Create the calendar subscription',
    description:
      "Create the caller's own calendar feed for the flat, so a calendar app can subscribe to the flat's events. Use it when calendar_feed_get returns subscription null; to read an existing feed use calendar_feed_get, to replace a leaked URL call calendar_feed_revoke and then this tool. Safe to repeat: if a feed is already active it is returned unchanged; after calendar_feed_revoke it creates a fresh feed with a new URL. Any member may call it; it notifies nobody. Returns subscription { feedUrl, createdAt, updatedAt }. feedUrl contains a secret token that grants read access to the flat's events, so show it only to the user and never post it in chat, notes or logs.",
    route: 'POST /calendar-subscription',
    idempotent: true,
    input: z.strictObject({}),
  }),
  defineTool({
    name: 'calendar_feed_revoke',
    title: 'Revoke the calendar subscription',
    description:
      "Switch off the caller's own calendar feed. The feed URL stops working at once and calendar apps subscribed to it stop updating; calendar_feed_create later makes a new feed with a different URL, the old URL never comes back. Use it when the user no longer wants the calendar synced; to replace a leaked URL call calendar_feed_create afterwards. Fails with 404 calendar_subscription_not_found when no feed is active. Affects only the caller's feed, not other members or the events; it notifies nobody. Returns revoked true.",
    route: 'DELETE /calendar-subscription',
    confirm: () => 'Turn off the calendar feed? Calendars that use it stop updating.',
    input: z.strictObject({}),
  }),
];
