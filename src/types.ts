export type Language = 'en' | 'tr';

export type FileStatus = 'added' | 'removed' | 'modified' | 'renamed' | 'copied' | 'changed' | 'unchanged';

export interface ChangedFile {
  filename: string;
  previousFilename?: string;
  status: FileStatus;
  additions: number;
  deletions: number;
  /** Unified diff for this file. GitHub omits it for binary or very large files. */
  patch?: string;
}

export interface CommitInfo {
  sha: string;
  message: string;
  /** GitHub login linked to the commit author, if any. */
  authorLogin: string | null;
  authorName: string | null;
  authorEmail: string | null;
}

export interface PullRequestData {
  number: number;
  title: string;
  body: string;
  authorLogin: string;
  /** "User", "Bot" or "Organization" as reported by GitHub. */
  authorType: string;
  headRef: string;
  headSha: string;
  baseRef: string;
  isFork: boolean;
  draft: boolean;
  files: ChangedFile[];
  commits: CommitInfo[];
  totals: { files: number; additions: number; deletions: number; commits: number };
  /** True when GitHub's API limits (3000 files / 250 commits) cut the lists short. */
  truncated: { files: boolean; commits: boolean };
}

export interface IssueComment {
  id: number;
  body: string;
}

/** The subset of the GitHub API the action needs. Kept small so tests can fake it. */
export interface GitHubClient {
  listFiles(pullNumber: number): Promise<ChangedFile[]>;
  listCommits(pullNumber: number): Promise<CommitInfo[]>;
  listComments(issueNumber: number): Promise<IssueComment[]>;
  createComment(issueNumber: number, body: string): Promise<number>;
  updateComment(commentId: number, body: string): Promise<void>;
}

/** Fields read from the `pull_request` webhook payload. */
export interface PullRequestPayload {
  number: number;
  title: string;
  body?: string | null;
  draft?: boolean;
  user: { login: string; type: string } | null;
  head: { ref: string; sha: string; repo: { full_name: string } | null };
  base: { ref: string; repo: { full_name: string } };
  changed_files?: number;
  commits?: number;
  additions?: number;
  deletions?: number;
}
