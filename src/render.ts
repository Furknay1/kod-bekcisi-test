import { COMMENT_MARKER } from './comment';
import { messages } from './i18n';
import type { Language, PullRequestData } from './types';

/** Wraps text in an inline code span that survives backticks inside it. */
export function code(text: string): string {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = '`'.repeat(longest + 1);
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
}

export function renderComment(pr: PullRequestData, lang: Language): string {
  const m = messages[lang];
  const n = (value: number) => value.toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-US');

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
  ].filter((x): x is string => typeof x === 'string');

  return [
    COMMENT_MARKER,
    `### 🛡️ ${m.title}`,
    '',
    '| | |',
    '|---|---|',
    ...rows.map(([k, v]) => `| ${k} | ${v} |`),
    '',
    ...notes.map((note) => `- ${note}`),
    ...(notes.length ? [''] : []),
    `> ${m.comingSoon}`,
    '',
    `<sub>${m.updatedFor(code(pr.headSha.slice(0, 7)))} · Kod Bekçisi</sub>`,
  ].join('\n');
}
