import { describe, expect, it } from 'vitest';
import { COMMENT_MARKER } from '../src/comment';
import { run, type RunInputs } from '../src/main';
import type { RegistryFetch } from '../src/registry';
import { addedFile, BASE_SHA, commit, FakeGitHub, file, payload } from './fakes';

function setup() {
  const gh = new FakeGitHub();
  gh.files = [file('src/a.ts', 5, 1)];
  gh.commits = [commit('feat')];
  const log = { infos: [] as string[], warnings: [] as string[] };
  const logger = { info: (m: string) => log.infos.push(m), warning: (m: string) => log.warnings.push(m) };
  /** Registry URLs looked up; the fake registry has no packages. */
  const registryCalls: string[] = [];
  const registry: RegistryFetch = async (url) => {
    registryCalls.push(url);
    return { status: 404 };
  };
  const go = (inputs: RunInputs = {}, eventName = 'pull_request') =>
    run({ eventName, payload: { pull_request: payload() }, inputs, client: gh, logger, registry });
  return { gh, log, logger, go, registryCalls };
}

/** A PR that changes auth, payments and CI without tests: high risk under the defaults. */
function riskyFiles() {
  // sensitive 30 (auth, payment, ci) + tests 20 + size 13 = 63
  const code = Array.from({ length: 700 }, (_, i) => `export const value${i} = compute(${i});`);
  return [
    addedFile('src/auth/session.ts', code),
    file('src/billing/invoice.ts', 10),
    file('.github/workflows/deploy.yml', 4),
  ];
}

describe('run', () => {
  it('skips events that are not pull requests', async () => {
    const { gh, go } = setup();
    const result = await go({}, 'push');
    expect(result.status).toBe('skipped');
    expect(gh.comments).toHaveLength(0);
  });

  it('comments once and updates the same comment on the next run', async () => {
    const { gh, go } = setup();
    const first = await go();
    const second = await go();

    expect(first).toMatchObject({ status: 'commented', created: true, score: 0, level: 'low', failMessage: null });
    expect(second).toMatchObject({ status: 'commented', created: false });
    expect(gh.comments).toHaveLength(1);
    expect(gh.comments[0]!.body.startsWith(COMMENT_MARKER)).toBe(true);
  });

  it('supports pull_request_target and Turkish output', async () => {
    const { gh, go } = setup();
    await go({ language: 'TR' }, 'pull_request_target');
    expect(gh.comments[0]!.body).toContain('Değişen dosya');
    expect(gh.labels).toEqual(['risk: düşük']);
  });

  it('falls back to English for an unknown language', async () => {
    const { gh, log, go } = setup();
    await go({ language: 'de' });
    expect(log.warnings[0]).toContain('Unknown language "de"');
    expect(gh.comments[0]!.body).toContain('Files changed');
  });

  it('scores a risky PR, labels it and leaves failing to fail-on', async () => {
    const { gh, go } = setup();
    gh.files = riskyFiles();

    const warnOnly = await go();
    expect(warnOnly).toMatchObject({ level: 'high', failMessage: null });
    expect(gh.labels).toEqual(['risk: high']);
    expect(gh.repoLabels.get('risk: high')).toBe('cf222e');

    const failing = await go({ failOn: 'high' });
    expect(failing.status !== 'skipped' && failing.failMessage).toContain('reaches fail-on: high');
    expect(gh.comments[0]!.body).toContain('`fail-on: high`');
  });

  it('reads settings from the base commit', async () => {
    const { gh, go } = setup();
    gh.files = riskyFiles();
    gh.contents[`${BASE_SHA}:.github/kod-bekcisi.yml`] = 'weights:\n  sensitive: 0\n  tests: 0\n  size: 0\n';
    gh.contents[`0123456789abcdef0123456789abcdef01234567:.github/kod-bekcisi.yml`] = 'weights:\n  size: 5\n';

    const result = await go();
    expect(result).toMatchObject({ score: 0, level: 'low' });
  });

  it('detects AI authorship and applies the multiplier', async () => {
    const { gh, log, go } = setup();
    gh.files = [file('src/a.ts', 400)]; // tests 20 + size 7 = 27, ×1.25 = 34
    gh.commits = [commit('feat\n\nCo-Authored-By: Claude <noreply@anthropic.com>')];

    const result = await go();
    expect(result).toMatchObject({ ai: 'yes', score: 34, level: 'medium' });
    expect(log.infos).toContain('AI authorship: yes (Claude).');
    expect(gh.comments[0]!.body).toContain('**Written with AI?** Yes (Claude) · score ×1.25');
  });

  it('checks added dependencies on the registry and scores a missing one as high risk', async () => {
    const { gh, log, go, registryCalls } = setup();
    const head = payload().head.sha;
    gh.files = [file('package.json', 1, 0)];
    gh.contents[`${BASE_SHA}:package.json`] = '{"dependencies":{"react":"^19"}}';
    gh.contents[`${head}:package.json`] = '{"dependencies":{"react":"^19","left-padx":"^1"}}';

    const result = await go();
    // dependencies 60 + sensitive (dependencies) 10
    expect(result).toMatchObject({ score: 70, level: 'high' });
    expect(registryCalls).toEqual(['https://registry.npmjs.org/left-padx']);
    expect(log.infos).toContain('Dependencies: 1 added, 1 flagged.');
    expect(gh.comments[0]!.body).toContain('`left-padx` (`package.json` line 1): does not exist on npm');
  });

  it('does not contact registries when the dependency weight is 0', async () => {
    const { gh, go, registryCalls } = setup();
    gh.files = [file('package.json', 1, 0, { status: 'added' })];
    gh.contents[`${payload().head.sha}:package.json`] = '{"dependencies":{"left-padx":"^1"}}';
    gh.contents[`${BASE_SHA}:.github/kod-bekcisi.yml`] = 'weights:\n  dependencies: 0\n';
    const result = await go();
    expect(result).toMatchObject({ score: 10, level: 'low' });
    expect(registryCalls).toEqual([]);
  });

  it('can be told not to label', async () => {
    const { gh, go } = setup();
    await go({ addLabel: 'false' });
    expect(gh.labels).toEqual([]);
  });

  it('warns about bad inputs and carries on', async () => {
    const { log, go } = setup();
    const result = await go({ failOn: 'sometimes', addLabel: 'maybe' });
    expect(result.status).toBe('commented');
    expect(log.warnings.join('\n')).toContain('Unknown fail-on "sometimes"');
    expect(log.warnings.join('\n')).toContain('Input "add-label" must be true or false');
  });

  it('reports instead of failing when the token cannot write (fork PR)', async () => {
    const { gh, log, go } = setup();
    gh.writeError = 403;
    const result = await go();
    expect(result.status).toBe('comment-failed');
    expect(result.status !== 'skipped' && result.body).toContain('Files changed');
    expect(log.warnings[0]).toContain('HTTP 403');
  });

  it('still fails on unexpected errors', async () => {
    const { gh, go } = setup();
    gh.writeError = 500;
    await expect(go()).rejects.toThrow('HTTP 500');
  });
});
