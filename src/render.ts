import { COMMENT_MARKER } from './comment';
import { messages, type Messages } from './i18n';
import type { RiskAssessment } from './score';
import { MAX_LOOKUPS } from './registry';
import { MIN_UNTESTED_LINES } from './signals';
import type {
  AiDetection,
  Language,
  Location,
  PullRequestData,
  RiskLevel,
  Signal,
  UncheckedDependencies,
} from './types';

/** Wraps text in an inline code span that survives backticks inside it. */
export function code(text: string): string {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = '`'.repeat(longest + 1);
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
}

const LEVEL_ICON: Record<RiskLevel, string> = { low: '🟢', medium: '🟡', high: '🔴' };
const MAX_ITEMS = 5;

type Format = (value: number) => string;

function signalDetails(signal: Signal, m: Messages, n: Format): string[] {
  const list = (items: string[]) => {
    const shown = items.slice(0, MAX_ITEMS).join(', ');
    const rest = items.length - MAX_ITEMS;
    return rest > 0 ? `${shown} ${m.more(n(rest))}` : shown;
  };
  const at = (l: Location) => m.at(code(l.file), n(l.line));
  const capped = (lines: string[], total: number) =>
    total > MAX_ITEMS ? [...lines.slice(0, MAX_ITEMS), m.more(n(total - MAX_ITEMS))] : lines;

  switch (signal.id) {
    case 'size':
      return [m.size(n(signal.lines), n(signal.files))];
    case 'tests':
      return [
        ...(!signal.testsTouched && signal.codeLines >= MIN_UNTESTED_LINES
          ? [m.testsMissing(n(signal.codeLines), n(signal.codeFiles.length))]
          : []),
        ...(signal.deletedTests.length ? [m.testsDeleted(list(signal.deletedTests.map(code)))] : []),
      ];
    case 'sensitive':
      return signal.hits.map((h) => `${m.category[h.category]}: ${list(h.files.map(code))}`);
    case 'secrets':
      return [...capped(signal.hits.map((h) => `${at(h)}: ${m.secret[h.kind]}`), signal.hits.length), m.secretNote];
    case 'duplication':
      return capped(
        signal.blocks.map((b) => m.repeated(n(b.length), list(b.locations.map(at)))),
        signal.blocks.length,
      );
    case 'dependencies': {
      const lines = signal.findings.map((f) => {
        const where = f.line ? at({ file: f.file, line: f.line }) : code(f.file);
        const days = f.ageDays === undefined ? '' : m.daysAgo(f.ageDays, n(f.ageDays));
        return `${code(f.name)} (${where}): ${m.dependency[f.status](m.ecosystem[f.ecosystem], days)}`;
      });
      const missing = signal.findings.some((f) => f.status === 'missing');
      return [...capped(lines, lines.length), ...(missing ? [m.dependencyNote] : [])];
    }
  }
}

function dependencyNotes(unchecked: UncheckedDependencies | undefined, m: Messages, n: Format): string[] {
  if (!unchecked) return [];
  const notes: string[] = [];
  const names = unchecked.unreachable.map((d) => code(d.name));
  if (names.length) {
    const shown = names.slice(0, MAX_ITEMS).join(', ');
    notes.push(m.dependencyUnreachable(names.length > MAX_ITEMS ? `${shown} ${m.more(n(names.length - MAX_ITEMS))}` : shown));
  }
  if (unchecked.overLimit > 0) notes.push(m.dependencyOverLimit(n(MAX_LOOKUPS), n(unchecked.overLimit)));
  return notes;
}

function aiSection(ai: AiDetection, multiplier: number, m: Messages, n: Format): string[] {
  if (ai.verdict === 'no') return [`**${m.aiHeading}** ${m.aiVerdict.no}. _${m.aiNone}_`];
  const tools = ai.tools.length ? ` (${ai.tools.join(', ')})` : '';
  const factor = multiplier !== 1 ? ` · ${m.multiplier(n(multiplier))}` : '';
  const items = ai.evidence.map((e) => {
    const text = m.evidence[e.kind](code(e.detail), e.sha ? code(e.sha) : '');
    return `- ${text}${e.count > 1 ? ` ${m.moreCommits(n(e.count - 1))}` : ''}`;
  });
  const shown = items.length > MAX_ITEMS ? [...items.slice(0, MAX_ITEMS), `- ${m.more(n(items.length - MAX_ITEMS))}`] : items;
  return [`**${m.aiHeading}** ${m.aiVerdict[ai.verdict]}${tools}${factor}`, '', ...shown];
}

export interface RenderOptions {
  /** AI-authorship result; the section is left out when missing. */
  ai?: AiDetection;
  /** Set when the check fails because of the `fail-on` input. */
  failedAt?: RiskLevel | null;
  /** Added packages the dependency check could not look up. */
  uncheckedDependencies?: UncheckedDependencies;
}

export function renderComment(
  pr: PullRequestData,
  risk: RiskAssessment,
  lang: Language,
  options: RenderOptions = {},
): string {
  const m = messages[lang];
  const n: Format = (value) => value.toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-US');

  const rows: [string, string][] = [
    [m.filesChanged, n(pr.totals.files)],
    [m.lines, `+${n(pr.totals.additions)} / −${n(pr.totals.deletions)}`],
    [m.commits, n(pr.totals.commits)],
    [m.author, `@${pr.authorLogin}`],
    [m.branch, `${code(pr.headRef)} → ${code(pr.baseRef)}`],
  ];

  const notes = [
    pr.draft && m.draft,
    pr.isFork && m.fork,
    pr.truncated.files && m.truncatedFiles,
    pr.truncated.commits && m.truncatedCommits,
    ...dependencyNotes(options.uncheckedDependencies, m, n),
  ].filter((x): x is string => typeof x === 'string');

  const signalLines = risk.signals.flatMap(({ signal, points }) => [
    `- **${m.signal[signal.id]}** · +${n(points)}`,
    ...signalDetails(signal, m, n).map((d) => `  - ${d}`),
  ]);

  return [
    COMMENT_MARKER,
    `### 🛡️ ${m.title}: ${LEVEL_ICON[risk.level]} ${m.level[risk.level]} · ${n(risk.score)}/100`,
    '',
    ...(options.failedAt ? [`**${m.failed(code(`fail-on: ${options.failedAt}`))}**`, ''] : []),
    ...(options.ai ? [...aiSection(options.ai, risk.multiplier, m, n), ''] : []),
    ...(signalLines.length ? [`**${m.signalsHeading}**`, '', ...signalLines] : [m.noSignals]),
    '',
    ...notes.map((note) => `- ${note}`),
    ...(notes.length ? [''] : []),
    '<details>',
    `<summary>${m.details}</summary>`,
    '',
    '| | |',
    '|---|---|',
    ...rows.map(([k, v]) => `| ${k} | ${v} |`),
    '',
    '</details>',
    '',
    `<sub>${m.updatedFor(code(pr.headSha.slice(0, 7)))} · Kod Bekçisi</sub>`,
  ].join('\n');
}
