import type { ChangedFile, CommitInfo, GitHubClient, IssueComment, PullRequestPayload } from '../src/types';

/** In-memory stand-in for the GitHub API. */
export class FakeGitHub implements GitHubClient {
  files: ChangedFile[] = [];
  commits: CommitInfo[] = [];
  comments: IssueComment[] = [];
  /** When set, writes throw an error carrying this HTTP status. */
  writeError: number | null = null;
  private nextId = 1000;

  async listFiles() {
    return this.files;
  }
  async listCommits() {
    return this.commits;
  }
  async listComments() {
    return this.comments;
  }
  async createComment(_issue: number, body: string) {
    this.failIfNeeded();
    const id = this.nextId++;
    this.comments.push({ id, body });
    return id;
  }
  async updateComment(id: number, body: string) {
    this.failIfNeeded();
    const c = this.comments.find((x) => x.id === id);
    if (!c) throw Object.assign(new Error('Not Found'), { status: 404 });
    c.body = body;
  }
  private failIfNeeded() {
    if (this.writeError) throw Object.assign(new Error(`HTTP ${this.writeError}`), { status: this.writeError });
  }
}

export function file(filename: string, additions = 1, deletions = 0, extra: Partial<ChangedFile> = {}): ChangedFile {
  return { filename, status: 'modified', additions, deletions, ...extra };
}

export function commit(message: string, extra: Partial<CommitInfo> = {}): CommitInfo {
  return { sha: 'a'.repeat(40), message, authorLogin: 'dev', authorName: 'Dev', authorEmail: 'dev@example.com', ...extra };
}

export function payload(extra: Partial<PullRequestPayload> = {}): PullRequestPayload {
  return {
    number: 7,
    title: 'Add feature',
    body: 'Adds a feature.',
    draft: false,
    user: { login: 'dev', type: 'User' },
    head: { ref: 'feature/x', sha: '0123456789abcdef0123456789abcdef01234567', repo: { full_name: 'acme/app' } },
    base: { ref: 'main', repo: { full_name: 'acme/app' } },
    ...extra,
  };
}
