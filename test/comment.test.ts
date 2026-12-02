import { describe, expect, it } from 'vitest';
import { clampBody, COMMENT_MARKER, MAX_COMMENT_LENGTH, upsertComment } from '../src/comment';
import { FakeGitHub } from './fakes';

describe('upsertComment', () => {
  it('creates the comment when none exists', async () => {
    const gh = new FakeGitHub();
    gh.comments = [{ id: 1, body: 'LGTM' }];

    const result = await upsertComment(gh, 7, 'hello');

    expect(result.created).toBe(true);
    expect(gh.comments).toHaveLength(2);
    expect(gh.comments[1]!.body).toBe(`${COMMENT_MARKER}\nhello`);
  });

  it('updates its own comment instead of adding another', async () => {
    const gh = new FakeGitHub();
    gh.comments = [
      { id: 1, body: 'LGTM' },
      { id: 2, body: `${COMMENT_MARKER}\nold` },
    ];

    const result = await upsertComment(gh, 7, `${COMMENT_MARKER}\nnew`);

    expect(result).toEqual({ id: 2, created: false });
    expect(gh.comments).toHaveLength(2);
    expect(gh.comments[1]!.body).toBe(`${COMMENT_MARKER}\nnew`);
    expect(gh.comments[0]!.body).toBe('LGTM');
  });

  it('keeps bodies under GitHub’s size limit', () => {
    const long = 'x'.repeat(MAX_COMMENT_LENGTH + 500);
    const clamped = clampBody(long);
    expect(clamped.length).toBe(MAX_COMMENT_LENGTH);
    expect(clamped.endsWith('…')).toBe(true);
    expect(clampBody('short')).toBe('short');
  });
});
