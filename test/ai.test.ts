import { describe, expect, it } from 'vitest';
import { detectAi } from '../src/ai';
import { collectPullRequest } from '../src/collect';
import type { CommitInfo, PullRequestPayload } from '../src/types';
import { commit, FakeGitHub, payload } from './fakes';

async function pr(extra: Partial<PullRequestPayload> = {}, commits: CommitInfo[] = [commit('feat: add thing')]) {
  const gh = new FakeGitHub();
  gh.commits = commits;
  return collectPullRequest(gh, payload(extra));
}

const branch = (ref: string) => ({ head: { ref, sha: 'c'.repeat(40), repo: { full_name: 'acme/app' } } });

describe('detectAi', () => {
  it('finds nothing in an ordinary PR, even from a person called Claude', async () => {
    const result = detectAi(
      await pr({}, [
        commit('fix: typo\n\nCo-authored-by: Ayşe Yılmaz <ayse@example.com>', {
          authorName: 'Claude Dupont',
          authorEmail: 'claude@dupont.fr',
        }),
      ]),
    );
    expect(result).toEqual({ verdict: 'no', tools: [], evidence: [] });
  });

  it('recognises Claude Code from commit trailers and the PR description', async () => {
    const trailer = 'Co-Authored-By: Claude <noreply@anthropic.com>';
    const commits = [1, 2, 3].map((i) => commit(`feat: step ${i}\n\n${trailer}`, { sha: `${i}`.repeat(40) }));
    const result = detectAi(await pr({ body: '## Summary\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)' }, commits));

    expect(result.verdict).toBe('yes');
    expect(result.tools).toEqual(['Claude']);
    expect(result.evidence).toEqual([
      { kind: 'pr-body', tool: 'Claude', detail: 'Generated with [Claude Code]', strength: 'strong', count: 1 },
      {
        kind: 'co-author',
        tool: 'Claude',
        detail: 'Co-authored-by: Claude <noreply@anthropic.com>',
        strength: 'strong',
        sha: '1111111',
        count: 3,
      },
    ]);
  });

  it('recognises the Copilot coding agent', async () => {
    const result = detectAi(
      await pr({ user: { login: 'Copilot', type: 'Bot' }, ...branch('copilot/fix-123') }, [
        commit('Initial plan', { authorLogin: 'Copilot', authorName: 'copilot-swe-agent[bot]', authorEmail: '198982749+Copilot@users.noreply.github.com' }),
      ]),
    );
    expect(result.verdict).toBe('yes');
    expect(result.tools).toEqual(['GitHub Copilot']);
    expect(result.evidence.map((e) => e.kind)).toEqual(['bot-author', 'branch', 'commit-author']);
  });

  it('recognises Aider from its commit messages and author names', async () => {
    const result = detectAi(await pr({}, [commit('aider: refactor parser', { authorName: 'Dev (aider)' })]));
    expect(result.verdict).toBe('yes');
    expect(result.tools).toEqual(['Aider']);
  });

  it('calls a branch name alone "likely"', async () => {
    const result = detectAi(await pr(branch('codex/add-tests')));
    expect(result).toMatchObject({ verdict: 'likely', tools: ['OpenAI Codex'] });
  });

  it('calls a vague description "likely" and names the tool when it can', async () => {
    const result = detectAi(await pr({ body: 'Most of this was written with ChatGPT, then cleaned up.' }));
    expect(result.verdict).toBe('likely');
    expect(result.evidence).toEqual([
      { kind: 'pr-body', tool: 'ChatGPT', detail: 'written with ChatGPT', strength: 'weak', count: 1 },
    ]);
  });

  it('treats two different weak traces as "yes"', async () => {
    const result = detectAi(await pr({ ...branch('claude/login'), body: 'Generated with AI assistance.' }));
    expect(result.verdict).toBe('yes');
    expect(result.tools).toEqual(['Claude', 'AI']);
  });

  it('shortens long details', async () => {
    const result = detectAi(await pr({}, [commit(`aider: ${'x'.repeat(200)}`)]));
    expect(result.evidence[0]!.detail.length).toBe(80);
    expect(result.evidence[0]!.detail.endsWith('…')).toBe(true);
  });
});
