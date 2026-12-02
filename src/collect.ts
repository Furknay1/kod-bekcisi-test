import type { GitHubClient, PullRequestData, PullRequestPayload } from './types';

/** Builds everything later stages need to know about a pull request. */
export async function collectPullRequest(
  client: GitHubClient,
  pr: PullRequestPayload,
): Promise<PullRequestData> {
  const [files, commits] = await Promise.all([client.listFiles(pr.number), client.listCommits(pr.number)]);

  const sum = (key: 'additions' | 'deletions') => files.reduce((n, f) => n + f[key], 0);
  const additions = pr.additions ?? sum('additions');
  const deletions = pr.deletions ?? sum('deletions');
  const fileCount = pr.changed_files ?? files.length;
  const commitCount = pr.commits ?? commits.length;

  const headRepo = pr.head.repo?.full_name;
  return {
    number: pr.number,
    title: pr.title,
    body: pr.body ?? '',
    authorLogin: pr.user?.login ?? 'ghost',
    authorType: pr.user?.type ?? 'User',
    headRef: pr.head.ref,
    headSha: pr.head.sha,
    baseRef: pr.base.ref,
    baseSha: pr.base.sha,
    labels: (pr.labels ?? []).map((l) => l.name),
    // A deleted fork has no head repo; treat it as a fork since it is not the base repo.
    isFork: headRepo !== pr.base.repo.full_name,
    draft: pr.draft ?? false,
    files,
    commits,
    totals: { files: fileCount, additions, deletions, commits: commitCount },
    truncated: { files: files.length < fileCount, commits: commits.length < commitCount },
  };
}
