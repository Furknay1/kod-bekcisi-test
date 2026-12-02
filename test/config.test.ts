import { describe, expect, it } from 'vitest';
import { defaultConfig, loadConfig, parseConfig } from '../src/config';
import { FakeGitHub } from './fakes';

describe('parseConfig', () => {
  it('returns the defaults for an empty file', () => {
    expect(parseConfig('')).toEqual({ config: defaultConfig(), warnings: [] });
  });

  it('reads every setting', () => {
    const { config, warnings } = parseConfig(
      [
        'thresholds:',
        '  medium: 20',
        '  high: 50',
        'weights:',
        '  size: 0',
        '  secrets: 2',
        'sensitive-paths:',
        '  - "src/core/**"',
        'ignore-paths:',
        '  - generated/**',
        'private-packages:',
        '  - "@acme/*"',
        'ai-multiplier:',
        '  yes: 1.5',
      ].join('\n'),
    );
    expect(warnings).toEqual([]);
    expect(config).toEqual({
      thresholds: { medium: 20, high: 50 },
      weights: { size: 0, tests: 1, sensitive: 1, secrets: 2, duplication: 1, dependencies: 1 },
      sensitivePaths: ['src/core/**'],
      ignorePaths: ['generated/**'],
      privatePackages: ['@acme/*'],
      aiMultiplier: { yes: 1.5, likely: 1.1 },
    });
  });

  it('reports bad values and keeps the defaults for them', () => {
    const { config, warnings } = parseConfig(
      ['weights:', '  size: lots', '  speed: 2', 'colour: blue', 'ignore-paths: generated'].join('\n'),
    );
    expect(config).toEqual(defaultConfig());
    expect(warnings).toEqual([
      '"weights.size" must be a number from 0 to 5; ignored.',
      'Unknown key "weights.speed"; expected one of: size, tests, sensitive, secrets, duplication, dependencies.',
      'Unknown key "colour"; ignored.',
      '"ignore-paths" must be a list of glob patterns; ignored.',
    ]);
  });

  it('rejects thresholds in the wrong order', () => {
    const { config, warnings } = parseConfig('thresholds:\n  medium: 70\n  high: 40\n');
    expect(config.thresholds).toEqual(defaultConfig().thresholds);
    expect(warnings[0]).toContain('must be lower');
  });

  it('survives invalid YAML and non-mapping files', () => {
    const broken = parseConfig('weights: [unclosed');
    expect(broken.config).toEqual(defaultConfig());
    expect(broken.warnings[0]).toMatch(/^Could not parse the file/);
    expect(parseConfig('- a\n- b').warnings).toEqual(['The file must be a YAML mapping; using defaults.']);
  });
});

describe('loadConfig', () => {
  function logger() {
    const log = { infos: [] as string[], warnings: [] as string[] };
    return { log, logger: { info: (m: string) => log.infos.push(m), warning: (m: string) => log.warnings.push(m) } };
  }

  it('uses the defaults when the file is missing', async () => {
    const { log, logger: l } = logger();
    expect(await loadConfig(new FakeGitHub(), '.github/kod-bekcisi.yml', 'abc', l)).toEqual(defaultConfig());
    expect(log.infos[0]).toContain('No .github/kod-bekcisi.yml');
  });

  it('reads the file at the given ref and names it in warnings', async () => {
    const gh = new FakeGitHub();
    gh.contents['abc:.github/kod-bekcisi.yml'] = 'weights:\n  size: 3\nfoo: 1\n';
    const { log, logger: l } = logger();
    const config = await loadConfig(gh, '.github/kod-bekcisi.yml', 'abc', l);
    expect(config.weights.size).toBe(3);
    expect(log.warnings).toEqual(['.github/kod-bekcisi.yml: Unknown key "foo"; ignored.']);
  });

  it('falls back to the defaults when the file cannot be read', async () => {
    const gh = new FakeGitHub();
    gh.contentError = 500;
    const { log, logger: l } = logger();
    expect(await loadConfig(gh, '.github/kod-bekcisi.yml', 'abc', l)).toEqual(defaultConfig());
    expect(log.warnings[0]).toContain('Could not read');
  });
});
