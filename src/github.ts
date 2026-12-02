import type { getOctokit } from '@actions/github';
import type { FileStatus, GitHubClient } from './types';

type Octokit = ReturnType<typeof getOctokit>;

/** Adapts Octokit to the small GitHubClient interface. Lists are fully paginated. */
export function createGitHubClient(octokit: Octokit, repo: { owner: string; repo: string }): GitHubClient {
  return {
    async listFiles(pullNumber) {
      const files = await octokit.paginate(octokit.rest.pulls.listFiles, {
        ...repo,
        pull_number: pullNumber,
        per_page: 100,
      });
      return files.map((f) => ({
        filename: f.filename,
        previousFilename: f.previous_filename,
        status: f.status as FileStatus,
        additions: f.additions,
        deletions: f.deletions,
        patch: f.patch,
      }));
    },

    async listCommits(pullNumber) {
      const commits = await octokit.paginate(octokit.rest.pulls.listCommits, {
        ...repo,
        pull_number: pullNumber,
        per_page: 100,
      });
      return commits.map((c) => ({
        sha: c.sha,
        message: c.commit.message,
        authorLogin: c.author?.login ?? null,
        authorName: c.commit.author?.name ?? null,
        authorEmail: c.commit.author?.email ?? null,
      }));
    },

    async listComments(issueNumber) {
      const comments = await octokit.paginate(octokit.rest.issues.listComments, {
        ...repo,
        issue_number: issueNumber,
        per_page: 100,
      });
      return comments.map((c) => ({ id: c.id, body: c.body ?? '' }));
    },

    async createComment(issueNumber, body) {
      const { data } = await octokit.rest.issues.createComment({ ...repo, issue_number: issueNumber, body });
      return data.id;
    },

    async updateComment(commentId, body) {
      await octokit.rest.issues.updateComment({ ...repo, comment_id: commentId, body });
    },
  };
}
