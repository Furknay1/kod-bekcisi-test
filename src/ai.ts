import type { AiDetection, AiEvidence, AiVerdict, PullRequestData } from './types';

interface ToolRule {
  name: string;
  /** GitHub login of the tool's bot account. */
  login?: RegExp;
  /** Matched against "Name <email>" of commit authors and co-authors. */
  identity?: RegExp;
  branch?: RegExp;
  /** Marker the tool writes into the PR description. */
  body?: RegExp;
  /** Marker the tool writes at the start of commit messages. */
  message?: RegExp;
}

/**
 * Traces that coding agents leave behind. Identities match on e-mail domains or bot names,
 * not first names, so a person called Claude or Devin is not mistaken for a tool.
 */
const TOOLS: ToolRule[] = [
  {
    name: 'Claude',
    login: /^claude(\[bot\])?$/i,
    identity: /@anthropic\.com>/i,
    branch: /^claude\//i,
    body: /generated with \[?claude code\]?|claude\.ai\/code/i,
  },
  {
    name: 'GitHub Copilot',
    login: /^(copilot|copilot-swe-agent|github-copilot)(\[bot\])?$/i,
    identity: /[+<]copilot@users\.noreply\.github\.com>|copilot-swe-agent/i,
    branch: /^copilot\//i,
    body: /copilot coding agent|generated (by|with) (github )?copilot/i,
  },
  {
    name: 'OpenAI Codex',
    login: /^(chatgpt-codex-connector|codex)(\[bot\])?$/i,
    identity: /@openai\.com>|chatgpt-codex-connector/i,
    branch: /^codex\//i,
    body: /chatgpt\.com\/codex|generated (by|with) (openai )?codex/i,
  },
  {
    name: 'Cursor',
    login: /^cursor(\[bot\])?$/i,
    identity: /@cursor\.(com|sh)>/i,
    branch: /^cursor\//i,
    body: /cursor\.com\/(agents|background-agent)|generated (by|with) cursor/i,
  },
  {
    name: 'Devin',
    login: /^devin-ai-integration(\[bot\])?$/i,
    identity: /devin-ai-integration|@cognition(-labs)?\.(ai|com)>/i,
    branch: /^devin\//i,
    body: /app\.devin\.ai/i,
  },
  { name: 'Jules', login: /^google-labs-jules(\[bot\])?$/i, identity: /google-labs-jules/i, body: /jules\.google/i },
  { name: 'Aider', identity: /\(aider\)|@aider\.chat>/i, message: /^aider: /i },
  { name: 'Amazon Q', login: /^amazon-q-developer(\[bot\])?$/i, identity: /amazon-q-developer/i },
  { name: 'Sweep', login: /^sweep-ai(\[bot\])?$/i, branch: /^sweep\//i },
];

/** "Written with ChatGPT" and the like: a hint, but it does not prove which tool or how much. */
const GENERIC_BODY =
  /\b(?:generated|written|created|authored)\s+(?:by|with|using)\s+(?:an?\s+)?(ai|llm|chatgpt|gpt-?\d[\w.-]*|gemini|claude|copilot|codex|cursor)\b/i;

const GENERIC_NAMES: Record<string, string> = {
  claude: 'Claude',
  copilot: 'GitHub Copilot',
  codex: 'OpenAI Codex',
  cursor: 'Cursor',
  gemini: 'Gemini',
  chatgpt: 'ChatGPT',
};

const CO_AUTHOR = /^co-authored-by:\s*(.+)$/gim;
const MAX_DETAIL = 80;

function short(text: string): string {
  const line = text.trim().split('\n')[0] ?? '';
  return line.length > MAX_DETAIL ? `${line.slice(0, MAX_DETAIL - 1)}…` : line;
}

export function detectAi(pr: PullRequestData): AiDetection {
  const evidence: AiEvidence[] = [];
  const add = (e: Omit<AiEvidence, 'count'>) => {
    const same = evidence.find((x) => x.kind === e.kind && x.tool === e.tool && x.detail === e.detail);
    if (same) same.count++;
    else evidence.push({ ...e, count: 1 });
  };

  for (const tool of TOOLS) {
    const t = tool.name;
    if (tool.login?.test(pr.authorLogin)) add({ kind: 'bot-author', tool: t, detail: pr.authorLogin, strength: 'strong' });
    if (tool.branch?.test(pr.headRef)) add({ kind: 'branch', tool: t, detail: pr.headRef, strength: 'weak' });
    const marker = tool.body?.exec(pr.body);
    if (marker) add({ kind: 'pr-body', tool: t, detail: short(marker[0]), strength: 'strong' });

    for (const c of pr.commits) {
      const sha = c.sha.slice(0, 7);
      const who = `${c.authorName ?? ''} <${c.authorEmail ?? ''}>`;
      if ((c.authorLogin && tool.login?.test(c.authorLogin)) || tool.identity?.test(who)) {
        add({ kind: 'commit-author', tool: t, detail: c.authorName ?? c.authorLogin ?? '', strength: 'strong', sha });
      }
      for (const [, coAuthor] of c.message.matchAll(CO_AUTHOR)) {
        if (coAuthor && tool.identity?.test(coAuthor.trim())) {
          add({ kind: 'co-author', tool: t, detail: short(`Co-authored-by: ${coAuthor}`), strength: 'strong', sha });
        }
      }
      if (tool.message?.test(c.message)) {
        add({ kind: 'commit-message', tool: t, detail: short(c.message), strength: 'strong', sha });
      }
    }
  }

  if (!evidence.some((e) => e.kind === 'pr-body')) {
    const hint = GENERIC_BODY.exec(pr.body);
    if (hint) {
      const tool = GENERIC_NAMES[hint[1]!.toLowerCase()] ?? 'AI';
      add({ kind: 'pr-body', tool, detail: short(hint[0]), strength: 'weak' });
    }
  }

  const weakKinds = new Set(evidence.filter((e) => e.strength === 'weak').map((e) => e.kind));
  const verdict: AiVerdict = evidence.some((e) => e.strength === 'strong') || weakKinds.size >= 2
    ? 'yes'
    : weakKinds.size === 1
      ? 'likely'
      : 'no';
  return { verdict, tools: [...new Set(evidence.map((e) => e.tool))], evidence };
}
