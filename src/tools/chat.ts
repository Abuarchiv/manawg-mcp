import { z } from 'zod';
import { defineTool } from './define.js';
import { uuid } from './fields.js';

const messageBody = z.string().trim().min(1).max(4000);
const emoji = z.string().trim().min(1).max(16);

export const chatTools = [
  defineTool({
    name: 'chat_list',
    title: 'List chat messages',
    description:
      'Read one page of the flat chat, oldest first, newest page by default, including entries about flat activity. Use it to catch up or to find a message id for another chat tool; for only the number of unread messages use chat_unread_count. It does not mark anything as read; use chat_mark_read for that.',
    route: 'GET /chat/messages',
    // Oldest first: a cut keeps the newest messages, and beforeId pages back from the oldest kept.
    keep: 'tail',
    input: z.strictObject({
      beforeId: uuid
        .optional()
        .describe(
          'Id of the oldest message you have, from chat_list, to page back; omit for the newest page.',
        ),
      limit: z
        .number()
        .int()
        .min(1)
        .max(100)
        .optional()
        .describe('Number of messages in the page; omit for the default.'),
    }),
  }),
  defineTool({
    name: 'chat_send',
    title: 'Send a chat message',
    description:
      'Post a new text message to the flat chat; to change one you already sent use chat_edit. Flatmates are notified, so send only what the user asked for. Every call posts another message. To mention someone, put "@Name" in the text and their member id in mentionMemberIds.',
    route: 'POST /chat/messages',
    input: z.strictObject({
      body: messageBody.describe('Message text.'),
      replyToMessageId: uuid
        .optional()
        .describe('Id of the message to reply to, from chat_list; omit if this is not a reply.'),
      mentionMemberIds: z
        .array(uuid)
        .max(20)
        .optional()
        .describe(
          'Member ids from flat_get, each mentioned only if the text has their exact "@Name"; omit to mention nobody.',
        ),
    }),
  }),
  defineTool({
    name: 'chat_edit',
    title: 'Edit a chat message',
    description:
      'Replace the text of a message you sent, within 15 minutes of sending; to post a new one use chat_send, to remove one chat_delete. The message is marked as edited and every "@Name" in the new text becomes a mention; nobody is notified again. Take the id from chat_list or chat_send.',
    route: 'PATCH /chat/messages/{id}',
    input: z.strictObject({
      id: uuid.describe('Id of your message, from chat_list or chat_send.'),
      body: messageBody.describe('New text that replaces the old one.'),
    }),
    body: (input) => ({ body: input.body }),
  }),
  defineTool({
    name: 'chat_react',
    title: 'Add a chat reaction',
    description:
      'Add your emoji reaction to a chat message; to answer with text use chat_send, to take a reaction back chat_unreact. You can add several different emojis to one message, and adding one you already set changes nothing. Deleted messages cannot be reacted to.',
    route: 'POST /chat/messages/{id}/reactions',
    effect: 'update',
    idempotent: true,
    input: z.strictObject({
      id: uuid.describe('Id of the message, from chat_list.'),
      emoji: emoji.describe('One emoji character, not a name or shortcode.'),
    }),
  }),
  defineTool({
    name: 'chat_unreact',
    title: 'Remove a chat reaction',
    description:
      "Remove one of your own emoji reactions from a chat message; to add one use chat_react. Other members' reactions stay, and removing a reaction you never set changes nothing. Take the message id and emoji from chat_list. Deleted messages cannot be changed.",
    route: 'DELETE /chat/messages/{id}/reactions',
    idempotent: true,
    input: z.strictObject({
      id: uuid.describe('Id of the message, from chat_list.'),
      emoji: emoji.describe('The emoji of your reaction, exactly as chat_list shows it.'),
    }),
  }),
  defineTool({
    name: 'chat_mark_read',
    title: 'Mark the chat as read',
    description:
      'Mark the chat as read up to a message, after reading it with chat_list. This lowers your chat_unread_count and is visible to flatmates as your read position. The marker only moves forward, so an older message is ignored; null resets it, and messages since you joined count as unread again.',
    route: 'POST /chat/read',
    effect: 'update',
    idempotent: true,
    input: z.strictObject({
      lastReadMessageId: uuid
        .nullable()
        .optional()
        .describe(
          'Id of the newest message read, from chat_list; null or omitted resets the marker.',
        ),
    }),
    body: (input) => ({ lastReadMessageId: input.lastReadMessageId ?? null }),
  }),
  defineTool({
    name: 'chat_unread_count',
    title: 'Count unread messages',
    description:
      'Count the chat messages from others that you have not read yet. Use it for a quick check; to read the messages use chat_list, and to clear the count use chat_mark_read. Before you first mark the chat as read, it counts from when you joined the flat.',
    route: 'GET /chat/unread-count',
    input: z.strictObject({}),
  }),
  defineTool({
    name: 'chat_delete',
    title: 'Delete a chat message',
    description:
      'Delete a chat message for everyone and erase its text; this cannot be undone. To fix the wording of a recent message of yours use chat_edit instead. Only the author or a flat admin can delete a message, and only an admin can delete a flat activity entry. Take the id from chat_list.',
    route: 'DELETE /chat/messages/{id}',
    confirm: () => 'Delete this chat message for everyone?',
    input: z.strictObject({
      id: uuid.describe('Id of the message, from chat_list.'),
    }),
  }),
];
