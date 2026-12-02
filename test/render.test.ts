import { describe, expect, it } from 'vitest';
import { collectPullRequest } from '../src/collect';
import { COMMENT_MARKER } from '../src/comment';
import { defaultConfig } from '../src/config';
import { code, renderComment } from '../src/render';
import { assessRisk, type RiskAssessment } from '../src/score';
import type { AiDetection, Signal } from '../src/types';
import { addedFile, commit, FakeGitHub, file, payload } from './fakes';

async function sample(extra = {}) {
  const gh = new FakeGitHub();
  gh.files = [file('src/a.ts', 1234, 5)];
  gh.commits = [commit('feat')];
  return collectPullRequest(gh, payload(extra));
}

const quiet: RiskAssessment = { score: 0, level: 'low', signals: [], multiplier: 1 };

describe('renderComment', () => {
  it('renders an English summary with the marker, level and short sha', async () => {
    const body = renderComment(await sample(), quiet, 'en');
    expect(body.startsWith(COMMENT_MARKER)).toBe(true);
    expect(body).toContain('### 🛡️ Kod Bekçisi: 🟢 Low risk · 0/100');
    expect(body).toContain('No risk signals found.');
    expect(body).toContain('| Files changed | 1 |');
    expect(body).toContain('| Lines | +1,234 / −5 |');
    expect(body).toContain('| Branch | `feature/x` → `main` |');
    expect(body).toContain('Updated for commit `0123456`');
    expect(body).not.toContain('draft');
  });

  it('renders Turkish with Turkish number formatting', async () => {
    const body = renderComment(await sample(), quiet, 'tr');
    expect(body).toContain('🟢 Düşük risk');
    expect(body).toContain('| Değişen dosya | 1 |');
    expect(body).toContain('+1.234 / −5');
    expect(body).toContain("commit'i için güncellendi");
  });

  it('adds notes for drafts, forks and truncated lists', async () => {
    const pr = await sample({
      draft: true,
      changed_files: 5000,
      head: { ref: 'p', sha: 'b'.repeat(40), repo: { full_name: 'someone/app' } },
    });
    const body = renderComment(pr, quiet, 'en');
    expect(body).toContain('- This pull request is a draft.');
    expect(body).toContain('- This pull request comes from a fork.');
    expect(body).toContain('only part of the file list');
  });

  it('lists signals by weighted points with their details', async () => {
    const signals: Signal[] = [
      { id: 'size', points: 12, lines: 640, files: 3 },
      {
        id: 'sensitive',
        points: 20,
        hits: [
          { category: 'auth', files: ['src/auth/login.ts'] },
          { category: 'dependencies', files: ['package.json'] },
        ],
      },
    ];
    const body = renderComment(await sample(), assessRisk(signals, defaultConfig()), 'en');
    expect(body).toContain('🟡 Medium risk · 32/100');
    const sensitive = body.indexOf('- **Sensitive files** · +20');
    const size = body.indexOf('- **Large change** · +12');
    expect(sensitive).toBeGreaterThan(-1);
    expect(size).toBeGreaterThan(sensitive);
    expect(body).toContain('  - authentication: `src/auth/login.ts`');
    expect(body).toContain('  - 640 lines changed across 3 files.');
  });

  it('shows where a secret is but never its value', async () => {
    const value = ['AKIA', 'QYLPMN5HHHFPZAM2'].join('');
    const pr = await sample();
    pr.files = [addedFile('src/config.ts', ['const region = "eu";', `const key = "${value}";`], 10)];
    const signals: Signal[] = [{ id: 'secrets', points: 60, hits: [{ file: 'src/config.ts', line: 11, kind: 'aws-access-key' }] }];
    const body = renderComment(pr, assessRisk(signals, defaultConfig()), 'tr');
    expect(body).toContain('🔴 Yüksek risk · 60/100');
    expect(body).toContain('`src/config.ts` satır 11: AWS erişim anahtarı');
    expect(body).toContain('Değer burada gösterilmiyor');
    expect(body).not.toContain(value);
  });

  it('caps long lists and says how many were left out', async () => {
    const files = Array.from({ length: 8 }, (_, i) => `src/auth/f${i}.ts`);
    const signals: Signal[] = [{ id: 'sensitive', points: 10, hits: [{ category: 'auth', files }] }];
    const body = renderComment(await sample(), assessRisk(signals, defaultConfig()), 'en');
    expect(body).toContain('`src/auth/f4.ts` and 3 more');
    expect(body).not.toContain('f5.ts');
  });

  it('shows the AI verdict with its evidence and multiplier', async () => {
    const ai: AiDetection = {
      verdict: 'yes',
      tools: ['Claude'],
      evidence: [
        { kind: 'branch', tool: 'Claude', detail: 'claude/login', strength: 'weak', count: 1 },
        { kind: 'co-author', tool: 'Claude', detail: 'Co-authored-by: Claude <noreply@anthropic.com>', strength: 'strong', sha: '1111111', count: 3 },
      ],
    };
    const risk = assessRisk([{ id: 'size', points: 40, lines: 900, files: 2 }], defaultConfig(), 'yes');
    const body = renderComment(await sample(), risk, 'tr', { ai });
    expect(body).toContain('**YZ ile mi yazılmış?** Evet (Claude) · puan ×1,25');
    expect(body).toContain('- dal adı `claude/login`');
    expect(body).toContain("- `1111111` commit'i: `Co-authored-by: Claude <noreply@anthropic.com>` (ve 2 commit daha)");
    expect(body).toContain('🟡 Orta risk · 50/100');
  });

  it('says when no AI trace was found, without claiming a person wrote it', async () => {
    const body = renderComment(await sample(), quiet, 'en', { ai: { verdict: 'no', tools: [], evidence: [] } });
    expect(body).toContain('**Written with AI?** No sign of it. _No known AI tool left a trace');
  });

  it('lists dependency findings with where they are and why they matter', async () => {
    const signals: Signal[] = [
      {
        id: 'dependencies',
        points: 85,
        findings: [
          { ecosystem: 'npm', name: 'left-padx', file: 'package.json', line: 12, status: 'missing' },
          { ecosystem: 'npm', name: '@acme/ui', file: 'package.json', line: 13, status: 'maybe-private' },
          { ecosystem: 'pypi', name: 'brandnew', file: 'requirements.txt', status: 'new', ageDays: 3 },
          { ecosystem: 'pypi', name: 'fresh', file: 'requirements.txt', line: 2, status: 'new', ageDays: 0 },
        ],
      },
    ];
    const risk = assessRisk(signals, defaultConfig());
    const en = renderComment(await sample(), risk, 'en');
    expect(en).toContain('- **New dependencies** · +85');
    expect(en).toContain('  - `left-padx` (`package.json` line 12): does not exist on npm');
    expect(en).toContain('  - `@acme/ui` (`package.json` line 13): not on public npm; if it is a private package');
    expect(en).toContain('  - `brandnew` (`requirements.txt`): first published on PyPI 3 days ago');
    expect(en).toContain('first published on PyPI today');
    expect(en).toContain('  - A package that does not exist cannot be installed.');

    const tr = renderComment(await sample(), risk, 'tr');
    expect(tr).toContain('- **Yeni bağımlılıklar** · +85');
    expect(tr).toContain('`left-padx` (`package.json` satır 12): npm üzerinde böyle bir paket yok');
    expect(tr).toContain('PyPI üzerinde ilk kez 3 gün önce yayımlanmış');
  });

  it('notes packages that could not be checked', async () => {
    const body = renderComment(await sample(), quiet, 'tr', {
      uncheckedDependencies: {
        unreachable: [{ ecosystem: 'npm', name: 'slow', file: 'package.json' }],
        overLimit: 4,
      },
    });
    expect(body).toContain('- Paket kaydına ulaşılamadı, kontrol edilmedi: `slow`.');
    expect(body).toContain('- Yalnızca ilk 20 yeni bağımlılık kontrol edildi; 4 tanesi edilmedi.');
  });

  it('explains a failed check', async () => {
    const body = renderComment(await sample(), { ...quiet, level: 'high', score: 70 }, 'en', { failedAt: 'high' });
    expect(body).toContain('**This check is marked as failed because the risk reached `fail-on: high`.**');
  });
});

describe('code', () => {
  it('escapes backticks inside branch names', () => {
    expect(code('main')).toBe('`main`');
    expect(code('we`ird')).toBe('``we`ird``');
    expect(code('`edge')).toBe('`` `edge ``');
  });
});
