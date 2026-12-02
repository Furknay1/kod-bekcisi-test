import { describe, expect, it } from 'vitest';
import { collectPullRequest } from '../src/collect';
import { COMMENT_MARKER } from '../src/comment';
import { code, renderComment } from '../src/render';
import { commit, FakeGitHub, file, payload } from './fakes';

async function sample(extra = {}) {
  const gh = new FakeGitHub();
  gh.files = [file('src/a.ts', 1234, 5)];
  gh.commits = [commit('feat')];
  return collectPullRequest(gh, payload(extra));
}

describe('renderComment', () => {
  it('renders an English summary with the marker and short sha', async () => {
    const body = renderComment(await sample(), 'en');
    expect(body.startsWith(COMMENT_MARKER)).toBe(true);
    expect(body).toContain('| Files changed | 1 |');
    expect(body).toContain('| Lines | +1,234 / −5 |');
    expect(body).toContain('| Branch | `feature/x` → `main` |');
    expect(body).toContain('Updated for commit `0123456`');
    expect(body).not.toContain('draft');
  });

  it('renders Turkish with Turkish number formatting', async () => {
    const body = renderComment(await sample(), 'tr');
    expect(body).toContain('| Değişen dosya | 1 |');
    expect(body).toContain('+1.234 / −5');
    expect(body).toContain("commit'i için güncellendi");
  });

  it('adds notes for drafts, forks and truncated lists', async () => {
    const pr = await sample({
      draft: true,
      changed_files: 5000,
      head: { ref: 'p', sha: 'b'.repeat(40), repo: { full_name: 'someone/app' } },
    });
    const body = renderComment(pr, 'en');
    expect(body).toContain('- This pull request is a draft.');
    expect(body).toContain('- This pull request comes from a fork.');
    expect(body).toContain('only part of the file list');
  });
});

describe('code', () => {
  it('escapes backticks inside branch names', () => {
    expect(code('main')).toBe('`main`');
    expect(code('we`ird')).toBe('``we`ird``');
    expect(code('`edge')).toBe('`` `edge ``');
  });
});
