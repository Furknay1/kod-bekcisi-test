import type { ChangedFile, CommitInfo, GitHubClient, IssueComment, PullRequestPayload } from '../src/types';

export function httpError(status: number): Error {
  return Object.assign(new Error(`HTTP ${status}`), { status });
}

/** In-memory stand-in for the GitHub API. */
export class FakeGitHub implements GitHubClient {
  files: ChangedFile[] = [];
  commits: CommitInfo[] = [];
  comments: IssueComment[] = [];
  /** Repository files, keyed by `${ref}:${path}`. */
  contents: Record<string, string> = {};
  /** Labels on the pull request. */
  labels: string[] = [];
  /** Labels that exist in the repository. */
  repoLabels = new Map<string, string>();
  /** When set, comment writes throw an error carrying this HTTP status. */
  writeError: number | null = null;
  /** When set, label calls throw an error carrying this HTTP status. */
  labelError: number | null = null;
  /** When set, reading a file throws an error carrying this HTTP status. */
  contentError: number | null = null;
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
    if (this.writeError) throw httpError(this.writeError);
    const id = this.nextId++;
    this.comments.push({ id, body });
    return id;
  }
  async updateComment(id: number, body: string) {
    if (this.writeError) throw httpError(this.writeError);
    const c = this.comments.find((x) => x.id === id);
    if (!c) throw httpError(404);
    c.body = body;
  }
  async getFileContent(path: string, ref: string) {
    if (this.contentError) throw httpError(this.contentError);
    return this.contents[`${ref}:${path}`] ?? null;
  }
  async createLabel(name: string, color: string) {
    if (this.labelError) throw httpError(this.labelError);
    if (this.repoLabels.has(name)) throw httpError(422);
    this.repoLabels.set(name, color);
  }
  async addLabels(_issue: number, labels: string[]) {
    if (this.labelError) throw httpError(this.labelError);
    for (const l of labels) if (!this.labels.includes(l)) this.labels.push(l);
  }
  async removeLabel(_issue: number, name: string) {
    if (this.labelError) throw httpError(this.labelError);
    if (!this.labels.includes(name)) throw httpError(404);
    this.labels = this.labels.filter((l) => l !== name);
  }
}

export function file(filename: string, additions = 1, deletions = 0, extra: Partial<ChangedFile> = {}): ChangedFile {
  return { filename, status: 'modified', additions, deletions, ...extra };
}

/** A file whose patch adds the given lines starting at `start`. */
export function addedFile(filename: string, lines: string[], start = 1, extra: Partial<ChangedFile> = {}): ChangedFile {
  const patch = [`@@ -0,0 +${start},${lines.length} @@`, ...lines.map((l) => `+${l}`)].join('\n');
  return { filename, status: 'added', additions: lines.length, deletions: 0, patch, ...extra };
}

export function commit(message: string, extra: Partial<CommitInfo> = {}): CommitInfo {
  return { sha: 'a'.repeat(40), message, authorLogin: 'dev', authorName: 'Dev', authorEmail: 'dev@example.com', ...extra };
}

export const BASE_SHA = 'fedcba9876543210fedcba9876543210fedcba98';

export function payload(extra: Partial<PullRequestPayload> = {}): PullRequestPayload {
  return {
    number: 7,
    title: 'Add feature',
    body: 'Adds a feature.',
    draft: false,
    user: { login: 'dev', type: 'User' },
    head: { ref: 'feature/x', sha: '0123456789abcdef0123456789abcdef01234567', repo: { full_name: 'acme/app' } },
    base: { ref: 'main', sha: BASE_SHA, repo: { full_name: 'acme/app' } },
    ...extra,
  };
}
