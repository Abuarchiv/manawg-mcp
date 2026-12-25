import { z } from 'zod';
import { defineTool } from './define.js';
import { imageUrl, isoDateTime, uuid } from './fields.js';

const noteContent = z.string().trim().min(1).max(2000);
const commentContent = z.string().trim().min(1).max(600);
const noteKind = z.enum(['info', 'question', 'problem', 'request', 'decision']);
const reaction = z.enum(['seen', 'take', 'ok']);

export const postTools = [
  defineTool({
    name: 'post_list',
    title: 'List posts',
    description:
      'List the noticeboard posts flatmates wrote, including chore swap requests, with reactions and comments. Use it to get post ids and updatedAt for the other post tools. Finished posts (resolved, info or decision) drop off after 30 days without activity unless pinned. For the live conversation use chat_list.',
    route: 'GET /announcements',
    input: z.strictObject({}),
  }),
  defineTool({
    name: 'post_comment_list',
    title: 'List comments on a post',
    description:
      'List the comments on one noticeboard post, oldest first. Use it when you only need one post, including one that has dropped off the board; post_list already embeds the comments of every listed post. To reply use post_comment_create.',
    route: 'GET /announcements/{id}/comments',
    input: z.strictObject({ id: uuid.describe('Id of the post, from post_list.') }),
  }),
  defineTool({
    name: 'post_create',
    title: 'Write a post',
    description:
      'Write a noticeboard post and notify the other members. To ask flatmates to take over a chore, pass choreId from chore_list. One swap request stays open per chore (a repeat returns it, writing nothing) until the chore is handed to someone else, completed, skipped or deleted, or the post is resolved. To reply use post_comment_create.',
    route: 'POST /announcements',
    input: z.strictObject({
      content: noteContent.describe(
        'Text of the post; for a swap request, say what you are asking.',
      ),
      kind: noteKind
        .optional()
        .describe(
          'Omitted means request with choreId, otherwise info; info and decision posts fade from the board.',
        ),
      choreId: uuid
        .optional()
        .describe(
          'Chore to ask others to take over, from chore_list; an unknown id gives an ordinary post.',
        ),
      imageUrl: imageUrl.describe(
        'URL of an image already uploaded to this flat in the ManaWG app; omit for text only.',
      ),
    }),
    body: ({ choreId, kind, ...post }) =>
      choreId === undefined
        ? { ...post, kind: kind ?? 'info' }
        : { ...post, kind: kind ?? 'request', choreId, source: 'chore_swap' },
  }),
  defineTool({
    name: 'post_update',
    title: 'Edit a post',
    description:
      'Resolve, reopen, pin, retype or rewrite a post. Author or admin only, but members who reacted take may also change status. Swap request text is locked. Resolving notifies the author and takers. Pass updatedAt from post_list as expectedUpdatedAt to avoid overwriting newer edits. To remove the post use post_delete.',
    route: 'PATCH /announcements/{id}',
    input: z
      .strictObject({
        id: uuid.describe('Id of the post to change, from post_list.'),
        status: z
          .enum(['open', 'resolved'])
          .optional()
          .describe('resolved closes the post, open reopens it; omit to leave unchanged.'),
        pinned: z
          .boolean()
          .optional()
          .describe('true pins the post to the top, false unpins it; omit to leave unchanged.'),
        kind: noteKind.optional().describe('New type of the post; omit to leave unchanged.'),
        content: noteContent
          .optional()
          .describe('Replaces the whole text; omit to leave unchanged.'),
        expectedUpdatedAt: isoDateTime
          .optional()
          .describe(
            'updatedAt of the post from post_list; omit to skip the concurrent-edit check.',
          ),
      })
      .refine(
        (input) =>
          [input.status, input.pinned, input.kind, input.content].some(
            (field) => field !== undefined,
          ),
        {
          message: 'Send at least one of status, pinned, kind and content',
          path: ['status'],
        },
      ),
  }),
  defineTool({
    name: 'post_delete',
    title: 'Delete a post',
    description:
      'Permanently delete a noticeboard post with its comments and reactions; there is no undo. Author or admin only. Nobody is notified. To close a post without deleting it use post_update with status resolved, and to remove a single comment use post_comment_delete.',
    route: 'DELETE /announcements/{id}',
    confirm: () => 'Delete this post and its comments?',
    input: z.strictObject({ id: uuid.describe('Id of the post to delete, from post_list.') }),
  }),
  defineTool({
    name: 'post_comment_create',
    title: 'Add a comment to a post',
    description:
      'Add a comment to a noticeboard post and notify the post author and the members who reacted take. Use it to reply; to start a new topic use post_create, and for the live conversation use chat_send.',
    route: 'POST /announcements/{id}/comments',
    input: z.strictObject({
      id: uuid.describe('Id of the post to comment on, from post_list.'),
      content: commentContent.describe('Text of the comment.'),
    }),
  }),
  defineTool({
    name: 'post_comment_update',
    title: 'Edit your own comment',
    description:
      'Replace the text of your own comment on a noticeboard post. Only its author may edit it, not even an admin. Nobody is notified. To remove it use post_comment_delete, to add another use post_comment_create.',
    route: 'PATCH /announcements/{id}/comments/{commentId}',
    input: z.strictObject({
      id: uuid.describe('Id of the post the comment belongs to, from post_list.'),
      commentId: uuid.describe('Id of your comment, from post_comment_list or post_list.'),
      content: commentContent.describe('Replaces the whole comment.'),
    }),
  }),
  defineTool({
    name: 'post_comment_delete',
    title: 'Delete a comment',
    description:
      'Permanently delete one comment from a noticeboard post; there is no undo. The comment author or an admin may do it, and nobody is notified. To change the text use post_comment_update, to delete the whole post use post_delete.',
    route: 'DELETE /announcements/{id}/comments/{commentId}',
    confirm: () => 'Delete this comment?',
    input: z.strictObject({
      id: uuid.describe('Id of the post the comment belongs to, from post_list.'),
      commentId: uuid.describe('Id of the comment to delete, from post_comment_list or post_list.'),
    }),
  }),
  defineTool({
    name: 'post_react',
    title: 'Set a reaction',
    description:
      'Set or remove your own seen, ok or take reaction on a post; to write text use post_comment_create. take means you will handle it: you may then resolve the post with post_update and are notified of comments. The kinds are independent and nobody is notified of a reaction. take cannot be set on a resolved post; reopen it first.',
    route: 'POST /announcements/{id}/reactions',
    effect: 'update',
    idempotent: true,
    input: z.strictObject({
      id: uuid.describe('Id of the post to react to, from post_list.'),
      reaction: reaction.describe('Reaction to set or remove; the others stay as they are.'),
      active: z.boolean().describe('true sets your reaction, false removes it.'),
    }),
  }),
];
