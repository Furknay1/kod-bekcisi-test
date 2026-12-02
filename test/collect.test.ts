import { describe, expect, it } from 'vitest';
import { collectPullRequest } from '../src/collect';
import { commit, FakeGitHub, file, payload } from './fakes';

describe('collectPullRequest', () => {
  it('combines the payload with files and commits from the API', async () => {
    const gh = new FakeGitHub();
    gh.files = [file('src/a.ts', 10, 2), file('README.md', 3, 1)];
    gh.commits = [commit('feat: a'), commit('fix: b')];

    const pr = await collectPullRequest(gh, payload());

    expect(pr).toMatchObject({
      number: 7,
      authorLogin: 'dev',
      headRef: 'feature/x',
      baseRef: 'main',
      isFork: false,
      draft: false,
      totals: { files: 2, additions: 13, deletions: 3, commits: 2 },
      truncated: { files: false, commits: false },
    });
    expect(pr.files).toHaveLength(2);
  });

  it('prefers payload totals and flags lists cut short by API limits', async () => {
    const gh = new FakeGitHub();
    gh.files = [file('a.ts')];
    gh.commits = [commit('x')];

    const pr = await collectPullRequest(
      gh,
      payload({ changed_files: 3500, commits: 300, additions: 90_000, deletions: 10 }),
    );

    expect(pr.totals).toEqual({ files: 3500, additions: 90_000, deletions: 10, commits: 300 });
    expect(pr.truncated).toEqual({ files: true, commits: true });
  });

  it('detects forks, including deleted ones', async () => {
    const gh = new FakeGitHub();
    const fork = payload({ head: { ref: 'patch-1', sha: 'f'.repeat(40), repo: { full_name: 'someone/app' } } });
    const gone = payload({ head: { ref: 'patch-1', sha: 'f'.repeat(40), repo: null } });

    expect((await collectPullRequest(gh, fork)).isFork).toBe(true);
    expect((await collectPullRequest(gh, gone)).isFork).toBe(true);
  });

  it('tolerates a missing body and a deleted author', async () => {
    const pr = await collectPullRequest(new FakeGitHub(), payload({ body: null, user: null }));
    expect(pr.body).toBe('');
    expect(pr.authorLogin).toBe('ghost');
  });
});
