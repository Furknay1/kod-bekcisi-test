import type { GitHubClient } from './types';

/** Hidden marker that identifies the single comment this action owns on a pull request. */
export const COMMENT_MARKER = '<!-- kod-bekcisi -->';

/** GitHub rejects comment bodies longer than 65 536 characters. */
export const MAX_COMMENT_LENGTH = 65_000;

export function clampBody(body: string, note = '\n\n…'): string {
  if (body.length <= MAX_COMMENT_LENGTH) return body;
  return body.slice(0, MAX_COMMENT_LENGTH - note.length) + note;
}

/**
 * Creates the Kod Bekçisi comment, or updates it in place if it already exists,
 * so a pull request never collects a stack of bot comments.
 */
export async function upsertComment(
  client: GitHubClient,
  issueNumber: number,
  body: string,
): Promise<{ id: number; created: boolean }> {
  const text = clampBody(body.includes(COMMENT_MARKER) ? body : `${COMMENT_MARKER}\n${body}`);
  const comments = await client.listComments(issueNumber);
  const existing = comments.find((c) => c.body.includes(COMMENT_MARKER));
  if (existing) {
    await client.updateComment(existing.id, text);
    return { id: existing.id, created: false };
  }
  return { id: await client.createComment(issueNumber, text), created: true };
}
