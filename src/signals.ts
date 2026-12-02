import type { Config } from './config';
import { addedLines, type AddedLine } from './diff';
import { createPathRules, isCodeFile, isTestFile, type PathRules } from './paths';
import type { ChangedFile, Location, PullRequestData, SecretKind, SensitiveCategory, Signal } from './types';

/** Many changed lines, and to a lesser degree many files, are harder to review well. Max 25. */
export function sizeSignal(files: ChangedFile[]): Signal {
  const lines = files.reduce((n, f) => n + f.additions + f.deletions, 0);
  const linePoints = lines <= 100 ? 0 : Math.min(20, Math.round(((lines - 100) / 900) * 20));
  const filePoints = files.length <= 15 ? 0 : Math.min(5, Math.ceil((files.length - 15) / 5));
  return { id: 'size', points: linePoints + filePoints, lines, files: files.length };
}

/** Below this many added code lines, a PR without test changes is not flagged. */
export const MIN_UNTESTED_LINES = 20;

/** New code without test changes, or deleted tests. Max 25. */
export function testsSignal(files: ChangedFile[]): Signal {
  const code = files.filter(
    (f) => f.status !== 'removed' && f.additions > 0 && isCodeFile(f.filename) && !isTestFile(f.filename),
  );
  const codeLines = code.reduce((n, f) => n + f.additions, 0);
  const testsTouched = files.some((f) => isTestFile(f.filename) && f.status !== 'removed' && f.additions > 0);
  const deletedTests = files.filter((f) => f.status === 'removed' && isTestFile(f.filename)).map((f) => f.filename);

  const missing = !testsTouched && codeLines >= MIN_UNTESTED_LINES ? (codeLines >= 100 ? 20 : 10) : 0;
  const deleted = deletedTests.length > 0 ? 15 : 0;
  return {
    id: 'tests',
    points: Math.min(25, missing + deleted),
    codeFiles: code.map((f) => f.filename),
    codeLines,
    testsTouched,
    deletedTests,
  };
}

/** Changes to auth, payments, migrations, CI, infrastructure or dependencies. 10 per area, max 30. */
export function sensitiveSignal(files: ChangedFile[], rules: PathRules): Signal {
  const byCategory = new Map<SensitiveCategory, string[]>();
  for (const f of files) {
    const category = rules.sensitiveCategory(f.filename);
    if (category) byCategory.set(category, [...(byCategory.get(category) ?? []), f.filename]);
  }
  const hits = [...byCategory].map(([category, list]) => ({ category, files: list }));
  return { id: 'sensitive', points: Math.min(30, hits.length * 10), hits };
}

const SECRET_PATTERNS: [SecretKind, RegExp][] = [
  ['private-key', /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/],
  ['aws-access-key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['github-token', /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})/],
  ['slack-token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['stripe-key', /\b[rs]k_live_[A-Za-z0-9]{20,}/],
  ['google-api-key', /\bAIza[0-9A-Za-z_-]{35}/],
  ['anthropic-key', /\bsk-ant-[A-Za-z0-9_-]{20,}/],
  ['openai-key', /\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}/],
];

const GENERIC_SECRET =
  /(?:api[_-]?key|secret|passw(?:or)?d|token|access[_-]?key|private[_-]?key)["']?\s*[:=]\s*["']([^"'\s]{12,})["']/i;

const PLACEHOLDER =
  /^(?:x{4,}|\*{4,}|<[^>]*>|\$\{.*\}|\$\(.*\)|%[^%]+%)$|example|placeholder|changeme|change[_-]?me|your[_-]|dummy|fake|sample|redacted|not[_-]a[_-]real/i;

function secretKind(text: string): SecretKind | null {
  for (const [kind, re] of SECRET_PATTERNS) if (re.test(text)) return kind;
  const generic = GENERIC_SECRET.exec(text);
  const value = generic?.[1];
  if (value && !PLACEHOLDER.test(value) && new Set(value).size >= 8) return 'generic-secret';
  return null;
}

const MAX_SECRET_HITS = 20;

/** Credentials in added lines. Only the location is kept, never the matched text. 60 when found. */
export function secretsSignal(files: ChangedFile[]): Signal {
  const hits: (Location & { kind: SecretKind })[] = [];
  for (const f of files) {
    for (const added of addedLines(f.patch)) {
      const kind = secretKind(added.text);
      if (kind) hits.push({ file: f.filename, line: added.line, kind });
      if (hits.length >= MAX_SECRET_HITS) break;
    }
    if (hits.length >= MAX_SECRET_HITS) break;
  }
  return { id: 'secrets', points: hits.length > 0 ? 60 : 0, hits };
}

const WINDOW = 6;
const MIN_LINE_CHARS = 8;
const MAX_BLOCKS = 10;

interface Run {
  file: string;
  lines: (AddedLine & { norm: string })[];
}

/** Groups each file's added lines into runs, keeping only lines with real content. */
function meaningfulRuns(files: ChangedFile[]): Run[] {
  const runs: Run[] = [];
  for (const f of files) {
    const byRun = new Map<number, Run>();
    for (const added of addedLines(f.patch)) {
      const norm = added.text.trim().replace(/\s+/g, ' ');
      if (norm.length < MIN_LINE_CHARS || !/[A-Za-z0-9]/.test(norm)) continue;
      let run = byRun.get(added.run);
      if (!run) {
        run = { file: f.filename, lines: [] };
        byRun.set(added.run, run);
        runs.push(run);
      }
      run.lines.push({ ...added, norm });
    }
  }
  return runs;
}

/** The same block of at least six added lines appearing more than once. 10, or 15 for three or more blocks. */
export function duplicationSignal(files: ChangedFile[]): Signal {
  const runs = meaningfulRuns(files);
  const seen = new Map<string, { run: number; offset: number }>();
  const blocks = new Map<string, { length: number; locations: Location[] }>();

  runs.forEach((run, r) => {
    let i = 0;
    while (i + WINDOW <= run.lines.length) {
      const key = run.lines
        .slice(i, i + WINDOW)
        .map((l) => l.norm)
        .join('\n');
      const first = seen.get(key);
      const overlaps = first !== undefined && first.run === r && first.offset + WINDOW > i;
      if (!first || overlaps) {
        if (!first) seen.set(key, { run: r, offset: i });
        i++;
        continue;
      }

      const source = runs[first.run]!;
      let length = WINDOW;
      while (
        i + length < run.lines.length &&
        first.offset + length < source.lines.length &&
        !(first.run === r && first.offset + length >= i) &&
        run.lines[i + length]!.norm === source.lines[first.offset + length]!.norm
      ) {
        length++;
      }

      const origin = { file: source.file, line: source.lines[first.offset]!.line };
      const id = `${origin.file}:${origin.line}`;
      const block = blocks.get(id);
      const here = { file: run.file, line: run.lines[i]!.line };
      if (block) {
        block.length = Math.min(block.length, length);
        block.locations.push(here);
      } else {
        blocks.set(id, { length, locations: [origin, here] });
      }
      i += length;
    }
  });

  const found = [...blocks.values()];
  const points = found.length === 0 ? 0 : found.length >= 3 ? 15 : 10;
  return { id: 'duplication', points, blocks: found.slice(0, MAX_BLOCKS) };
}

/** Runs every rule-based signal. Ignored paths are skipped, except by the secret scan. */
export function evaluateSignals(pr: PullRequestData, config: Config): Signal[] {
  const rules = createPathRules(config);
  const reviewed = pr.files.filter((f) => !rules.isIgnored(f.filename));
  return [
    secretsSignal(pr.files),
    sensitiveSignal(reviewed, rules),
    testsSignal(reviewed),
    sizeSignal(reviewed),
    duplicationSignal(reviewed),
  ];
}
