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
    title: 'Read the noticeboard',
    description:
      'Lists the flat noticeboard: member-written posts, pinned first, then newest first (max 300). Each post carries kind, status, updatedAt, reactionCounts, myReactions, takers (members who reacted with take) and its comments. Finished posts (resolved, or info/decision) drop off the board 30 days after their last activity unless pinned; open questions, problems and requests stay. A post with source chore_swap is a swap request for a chore; chore_update with a new assignee or chore_complete closes it. Use this to find post ids and updatedAt for post_update; use post_comment_list to read the comments of one post by id.',
    route: 'GET /announcements',
    input: z.strictObject({}),
  }),
  defineTool({
    name: 'post_comment_list',
    title: 'Read the comments on a post',
    description:
      'Reads the comments of one noticeboard post, oldest first (max 500), each with id, memberId, content, createdAt, authorName and authorColor. Use it when you only need one post; post_list already embeds comments for all posts. To add a comment instead of reading them, use post_comment_create. Returns 404 announcement_not_found for an unknown post id.',
    route: 'GET /announcements/{id}/comments',
    input: z.strictObject({ id: uuid.describe('Id of the post, from post_list.') }),
  }),
  defineTool({
    name: 'post_create',
    title: 'Write a post',
    description:
      'Posts a new message to the flat noticeboard as the signed-in member and sends a push notification to the other members. Use it for announcements, questions or requests to the whole flat; to ask for a chore to be taken over pass its choreId, to reply on an existing post use post_comment_create, and for the live conversation use chat_send. The answer holds the created announcement and a warning when the push delivery could not be confirmed. An imageUrl that is not an app-issued upload of this flat fails with image_invalid; an upload that was deleted fails with image_removed.',
    route: 'POST /announcements',
    input: z.strictObject({
      content: noteContent.describe('Text of the post, shown as written on the noticeboard.'),
      kind: noteKind
        .optional()
        .describe(
          'Type of the post. info and decision are finished posts that fade from the board; question, problem and request stay on the board until resolved. Defaults to request with choreId, otherwise info.',
        ),
      choreId: uuid
        .optional()
        .describe(
          'Set it to ask the flat to take over this chore, from chore_list. Only one swap request stays open per chore; it closes when the chore is reassigned or completed.',
        ),
      imageUrl: imageUrl.describe(
        'Optional image attached to the post. Must be the URL of an image already uploaded to this flat through the ManaWG app; arbitrary URLs are rejected. Omit for a text-only post.',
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
      'Edits an existing noticeboard post: resolve or reopen it, pin or unpin it, change its kind, or rewrite its text. Send only the fields you want to change. content, pinned and kind may only be changed by the post author or an admin (otherwise 403 not_owner); content only on manually written posts (otherwise 403 content_locked). status may only be changed by the author, an admin, or a member who has set a take reaction on the post (otherwise 403 status_change_not_allowed). Resolving a post pushes a notification to the author and the takers. Pass expectedUpdatedAt to guard against concurrent edits: if the post changed meanwhile the call fails with 409 announcement_changed, so read post_list again before retrying. To remove a post use post_delete; to take it on use post_react.',
    route: 'PATCH /announcements/{id}',
    input: z
      .strictObject({
        id: uuid.describe('Id of the post to change, from post_list.'),
        status: z
          .enum(['open', 'resolved'])
          .optional()
          .describe(
            'Set resolved to close the post or open to reopen it. Omit to leave unchanged.',
          ),
        pinned: z
          .boolean()
          .optional()
          .describe(
            'true pins the post to the top of the board, false unpins it. Omit to leave unchanged.',
          ),
        kind: noteKind.optional().describe('New type of the post. Omit to leave unchanged.'),
        content: noteContent
          .optional()
          .describe('New text, replacing the old text completely. Omit to leave unchanged.'),
        expectedUpdatedAt: isoDateTime
          .optional()
          .describe(
            'The updatedAt of this post as last read from post_list (ISO 8601 with offset). If the post changed since, the update is rejected with announcement_changed. Omit to skip the check.',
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
      'Permanently deletes a noticeboard post together with its comments and reactions; this cannot be undone. Only the post author or an admin may do it (otherwise 403 not_owner), and nobody is notified. To close a post but keep it visible use post_update with status resolved instead; to remove only one comment use post_comment_delete.',
    route: 'DELETE /announcements/{id}',
    confirm: () => 'Delete this post and its comments?',
    input: z.strictObject({ id: uuid.describe('Id of the post to delete, from post_list.') }),
  }),
  defineTool({
    name: 'post_comment_create',
    title: 'Add a comment to a post',
    description:
      'Adds a comment to an existing noticeboard post as the signed-in member and pushes a notification to the post author and the takers (not to you). Use it to reply on a post; to start a new topic use post_create, and for the live conversation use chat_send. The answer holds the created comment (with its id, authorName and authorColor) and a warning when the push delivery could not be confirmed. Returns 404 announcement_not_found for an unknown post.',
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
      'Replaces the text of one of your own comments on a noticeboard post; nobody is notified. Only the comment author may edit it, not even an admin (403 not_owner); an unknown comment returns 404 comment_not_found. To remove a comment use post_comment_delete; to add a new one use post_comment_create.',
    route: 'PATCH /announcements/{id}/comments/{commentId}',
    input: z.strictObject({
      id: uuid.describe('Id of the post the comment belongs to, from post_list.'),
      commentId: uuid.describe('Id of the comment to edit, from post_comment_list or post_list.'),
      content: commentContent.describe('New text, replacing the old text completely.'),
    }),
  }),
  defineTool({
    name: 'post_comment_delete',
    title: 'Delete a comment',
    description:
      'Permanently deletes one comment from a noticeboard post; this cannot be undone. The comment author may delete it, and so may an admin as moderation (otherwise 403 not_owner); nobody is notified. An unknown comment returns 404 comment_not_found. To delete the whole post use post_delete; to change the text instead use post_comment_update.',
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
      'Sets or removes your own seen, ok or take reaction on one noticeboard post. seen means you read it, ok means you agree, take means you will handle it: it lets you resolve the post via post_update and makes you a taker, who is notified about new comments and when the post is resolved. Reaction kinds are independent, so you can hold several on one post. Use it to react, not to write text; use post_comment_create to reply. The call states the desired end state, so repeating it is safe and changes nothing. Reactions notify nobody. Any flat member may call it. Returns the reaction and active as stored. Setting take on an already resolved post fails with 409 announcement_resolved; reopen it first with post_update. Returns 404 announcement_not_found for an unknown post id.',
    route: 'POST /announcements/{id}/reactions',
    effect: 'update',
    idempotent: true,
    input: z.strictObject({
      id: uuid.describe('Id of the post to react to, from post_list.'),
      reaction: reaction.describe(
        'Which reaction kind to set or remove. Kinds are independent: setting one does not clear another.',
      ),
      active: z
        .boolean()
        .describe(
          'true sets your reaction, false removes it. Removing one you never set is a no-op.',
        ),
    }),
  }),
];
