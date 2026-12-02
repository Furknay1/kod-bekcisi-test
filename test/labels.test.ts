import { describe, expect, it } from 'vitest';
import { applyRiskLabel } from '../src/labels';
import { FakeGitHub } from './fakes';

function setup(labels: string[] = []) {
  const gh = new FakeGitHub();
  gh.labels = [...labels];
  const warnings: string[] = [];
  const logger = { info: () => {}, warning: (m: string) => warnings.push(m) };
  return { gh, warnings, logger };
}

describe('applyRiskLabel', () => {
  it('adds the label for the level, created in its colour', async () => {
    const { gh, logger } = setup();
    expect(await applyRiskLabel(gh, 7, [], 'high', 'en', logger)).toBe(true);
    expect(gh.labels).toEqual(['risk: high']);
    expect(gh.repoLabels.get('risk: high')).toBe('cf222e');
  });

  it('swaps an old risk label in either language and keeps other labels', async () => {
    const { gh, logger } = setup(['bug', 'risk: düşük']);
    await applyRiskLabel(gh, 7, [...gh.labels], 'medium', 'en', logger);
    expect(gh.labels).toEqual(['bug', 'risk: medium']);
  });

  it('does nothing when the right label is already there', async () => {
    const { gh, logger } = setup(['risk: orta']);
    await applyRiskLabel(gh, 7, ['risk: orta'], 'medium', 'tr', logger);
    expect(gh.labels).toEqual(['risk: orta']);
    expect(gh.repoLabels.size).toBe(0);
  });

  it('reuses a label that already exists in the repository', async () => {
    const { gh, logger } = setup();
    gh.repoLabels.set('risk: high', '000000');
    await applyRiskLabel(gh, 7, [], 'high', 'en', logger);
    expect(gh.labels).toEqual(['risk: high']);
    expect(gh.repoLabels.get('risk: high')).toBe('000000');
  });

  it('warns instead of failing when labels cannot be written', async () => {
    const { gh, warnings, logger } = setup();
    gh.labelError = 403;
    expect(await applyRiskLabel(gh, 7, [], 'low', 'en', logger)).toBe(false);
    expect(warnings[0]).toContain('HTTP 403');
  });
});
