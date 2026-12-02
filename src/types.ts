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
  /** Commit the PR targets; config is read from here so a PR cannot loosen its own rules. */
  baseSha: string;
  /** Label names on the PR when the event fired. */
  labels: string[];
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
  /** Text of a file at a commit, or null when it does not exist. */
  getFileContent(path: string, ref: string): Promise<string | null>;
  createLabel(name: string, color: string, description: string): Promise<void>;
  addLabels(issueNumber: number, labels: string[]): Promise<void>;
  removeLabel(issueNumber: number, name: string): Promise<void>;
}

export interface Logger {
  info(message: string): void;
  warning(message: string): void;
}

export type RiskLevel = 'low' | 'medium' | 'high';

export type SensitiveCategory = 'auth' | 'payment' | 'migration' | 'ci' | 'infra' | 'dependencies' | 'custom';

export type SecretKind =
  | 'aws-access-key'
  | 'github-token'
  | 'private-key'
  | 'slack-token'
  | 'stripe-key'
  | 'google-api-key'
  | 'anthropic-key'
  | 'openai-key'
  | 'generic-secret';

export interface Location {
  file: string;
  line: number;
}

/** One rule-based risk signal. `points` is the raw score before config weights. */
export type Signal =
  | { id: 'size'; points: number; lines: number; files: number }
  | { id: 'tests'; points: number; codeFiles: string[]; codeLines: number; testsTouched: boolean; deletedTests: string[] }
  | { id: 'sensitive'; points: number; hits: { category: SensitiveCategory; files: string[] }[] }
  /** Only where a secret is; the matched text is never kept. */
  | { id: 'secrets'; points: number; hits: (Location & { kind: SecretKind })[] }
  | { id: 'duplication'; points: number; blocks: { length: number; locations: Location[] }[] }
  | { id: 'dependencies'; points: number; findings: DependencyFinding[] };

export type SignalId = Signal['id'];

export type Ecosystem = 'npm' | 'pypi';

/** A package a pull request adds to a manifest such as package.json or requirements.txt. */
export interface AddedDependency {
  ecosystem: Ecosystem;
  /** Name as checked on the registry (PyPI names are normalised). */
  name: string;
  file: string;
  line?: number;
}

/**
 * missing: the public registry does not have it.
 * maybe-private: a scoped npm package the public registry does not have, which is often a private one.
 * new: first published less than 30 days ago.
 */
export type DependencyStatus = 'missing' | 'maybe-private' | 'new';

export interface DependencyFinding extends AddedDependency {
  status: DependencyStatus;
  ageDays?: number;
}

/** Added packages the action could not look up, so the comment can say so. */
export interface UncheckedDependencies {
  /** The registry did not answer in time or returned an error. */
  unreachable: AddedDependency[];
  /** Left out because only the first few added packages are looked up. */
  overLimit: number;
}

export type AiVerdict = 'yes' | 'likely' | 'no';

export type AiEvidenceKind = 'bot-author' | 'commit-author' | 'co-author' | 'commit-message' | 'branch' | 'pr-body';

export interface AiEvidence {
  kind: AiEvidenceKind;
  /** Tool the trace points to, such as "Claude" or "GitHub Copilot"; "AI" when unnamed. */
  tool: string;
  /** What was found: a login, trailer, branch name or phrase. */
  detail: string;
  /** Strong traces alone mean "yes"; weak ones mean "likely". */
  strength: 'strong' | 'weak';
  /** First commit carrying this trace, for commit-based evidence. */
  sha?: string;
  /** How many commits carry the same trace. */
  count: number;
}

export interface AiDetection {
  verdict: AiVerdict;
  tools: string[];
  evidence: AiEvidence[];
}

/** Fields read from the `pull_request` webhook payload. */
export interface PullRequestPayload {
  number: number;
  title: string;
  body?: string | null;
  draft?: boolean;
  user: { login: string; type: string } | null;
  head: { ref: string; sha: string; repo: { full_name: string } | null };
  base: { ref: string; sha: string; repo: { full_name: string } };
  labels?: { name: string }[];
  changed_files?: number;
  commits?: number;
  additions?: number;
  deletions?: number;
}
