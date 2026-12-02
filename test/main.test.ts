import { describe, expect, it } from 'vitest';
import { COMMENT_MARKER } from '../src/comment';
import { run } from '../src/main';
import { commit, FakeGitHub, file, payload } from './fakes';

function setup() {
  const gh = new FakeGitHub();
  gh.files = [file('src/a.ts', 5, 1)];
  gh.commits = [commit('feat')];
  const log = { infos: [] as string[], warnings: [] as string[] };
  const logger = { info: (m: string) => log.infos.push(m), warning: (m: string) => log.warnings.push(m) };
  return { gh, log, logger };
}

describe('run', () => {
  it('skips events that are not pull requests', async () => {
    const { gh, logger } = setup();
    const result = await run({ eventName: 'push', payload: {}, language: 'en', client: gh, logger });
    expect(result.status).toBe('skipped');
    expect(gh.comments).toHaveLength(0);
  });

  it('comments once and updates the same comment on the next run', async () => {
    const { gh, logger } = setup();
    const opts = { eventName: 'pull_request', payload: { pull_request: payload() }, language: 'en', client: gh, logger };

    const first = await run(opts);
    const second = await run(opts);

    expect(first).toMatchObject({ status: 'commented', created: true });
    expect(second).toMatchObject({ status: 'commented', created: false });
    expect(gh.comments).toHaveLength(1);
    expect(gh.comments[0]!.body.startsWith(COMMENT_MARKER)).toBe(true);
  });

  it('supports pull_request_target and Turkish output', async () => {
    const { gh, logger } = setup();
    await run({
      eventName: 'pull_request_target',
      payload: { pull_request: payload() },
      language: 'TR',
      client: gh,
      logger,
    });
    expect(gh.comments[0]!.body).toContain('Değişen dosya');
  });

  it('falls back to English for an unknown language', async () => {
    const { gh, log, logger } = setup();
    await run({ eventName: 'pull_request', payload: { pull_request: payload() }, language: 'de', client: gh, logger });
    expect(log.warnings[0]).toContain('Unknown language "de"');
    expect(gh.comments[0]!.body).toContain('Files changed');
  });

  it('reports instead of failing when the token cannot write (fork PR)', async () => {
    const { gh, log, logger } = setup();
    gh.writeError = 403;
    const result = await run({
      eventName: 'pull_request',
      payload: { pull_request: payload() },
      language: 'en',
      client: gh,
      logger,
    });
    expect(result.status).toBe('comment-failed');
    expect(result.status !== 'skipped' && result.body).toContain('Files changed');
    expect(log.warnings[0]).toContain('HTTP 403');
  });

  it('still fails on unexpected errors', async () => {
    const { gh, logger } = setup();
    gh.writeError = 500;
    await expect(
      run({ eventName: 'pull_request', payload: { pull_request: payload() }, language: 'en', client: gh, logger }),
    ).rejects.toThrow('HTTP 500');
  });
});
