import { describe, expect, it } from 'vitest';
import { checkDependencies, dependencyPoints, MAX_LOOKUPS, registryUrl, type RegistryFetch } from '../src/registry';
import type { AddedDependency, DependencyFinding } from '../src/types';

const NOW = new Date('2026-12-02T12:00:00Z');
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();

const npm = (name: string, line = 1): AddedDependency => ({ ecosystem: 'npm', name, file: 'package.json', line });
const pypi = (name: string): AddedDependency => ({ ecosystem: 'pypi', name, file: 'requirements.txt', line: 1 });

/** A fake registry keyed by URL. Unknown URLs answer 404. */
function registry(pages: Record<string, Awaited<ReturnType<RegistryFetch>> | Error>) {
  const calls: string[] = [];
  const fetcher: RegistryFetch = async (url) => {
    calls.push(url);
    const page = pages[url];
    if (page instanceof Error) throw page;
    return page ?? { status: 404 };
  };
  return { fetcher, calls };
}

describe('registryUrl', () => {
  it('builds npm and PyPI URLs, keeping the scope readable', () => {
    expect(registryUrl(npm('left-pad'))).toBe('https://registry.npmjs.org/left-pad');
    expect(registryUrl(npm('@types/node'))).toBe('https://registry.npmjs.org/@types%2Fnode');
    expect(registryUrl(pypi('flask-login'))).toBe('https://pypi.org/pypi/flask-login/json');
  });
});

describe('checkDependencies', () => {
  it('flags missing, private-looking and brand-new packages', async () => {
    const { fetcher } = registry({
      'https://registry.npmjs.org/react': { status: 200, body: { time: { created: '2011-10-26T17:46:21Z' } } },
      'https://registry.npmjs.org/fresh-thing': { status: 200, body: { time: { created: daysAgo(3) } } },
      'https://pypi.org/pypi/brandnew/json': {
        status: 200,
        body: {
          releases: {
            '0.2': [{ upload_time_iso_8601: daysAgo(1) }],
            '0.1': [{ upload_time_iso_8601: daysAgo(12) }],
          },
        },
      },
      'https://pypi.org/pypi/django/json': { status: 200, tooLarge: true },
    });
    const deps = [npm('react'), npm('left-padx'), npm('@acme/ui'), npm('fresh-thing'), pypi('brandnew'), pypi('django')];
    const { signal, unchecked } = await checkDependencies(deps, fetcher, NOW);

    expect(signal.findings).toEqual([
      { ...npm('left-padx'), status: 'missing' },
      { ...npm('@acme/ui'), status: 'maybe-private' },
      { ...npm('fresh-thing'), status: 'new', ageDays: 3 },
      { ...pypi('brandnew'), status: 'new', ageDays: 12 },
    ]);
    expect(signal.points).toBe(85); // 60 + 10 + 25, capped at 85
    expect(unchecked).toEqual({ unreachable: [], overLimit: 0 });
  });

  it('treats an unpublished npm package as missing', async () => {
    const { fetcher } = registry({
      'https://registry.npmjs.org/gone': { status: 200, body: { time: { created: '2015-01-01T00:00:00Z', unpublished: {} } } },
    });
    const { signal } = await checkDependencies([npm('gone')], fetcher, NOW);
    expect(signal.findings.map((f) => f.status)).toEqual(['missing']);
  });

  it('reports registry trouble instead of guessing', async () => {
    const { fetcher } = registry({
      'https://registry.npmjs.org/slow': new Error('The operation was aborted due to timeout'),
      'https://pypi.org/pypi/flaky/json': { status: 503 },
    });
    const { signal, unchecked } = await checkDependencies([npm('slow'), pypi('flaky')], fetcher, NOW);
    expect(signal).toMatchObject({ points: 0, findings: [] });
    expect(unchecked.unreachable.map((d) => d.name)).toEqual(['slow', 'flaky']);
  });

  it('looks up at most MAX_LOOKUPS packages and counts the rest', async () => {
    const deps = Array.from({ length: MAX_LOOKUPS + 3 }, (_, i) => npm(`pkg-${i}`));
    const { fetcher, calls } = registry({});
    const { signal, unchecked } = await checkDependencies(deps, fetcher, NOW);
    expect(calls).toHaveLength(MAX_LOOKUPS);
    expect(signal.findings).toHaveLength(MAX_LOOKUPS);
    expect(unchecked.overLimit).toBe(3);
  });
});

describe('dependencyPoints', () => {
  const f = (status: DependencyFinding['status'], n: number) =>
    Array.from({ length: n }, (_, i): DependencyFinding => ({ ...npm(`p${i}`), status }));

  it('scores and caps each kind', () => {
    expect(dependencyPoints([])).toBe(0);
    expect(dependencyPoints(f('missing', 3))).toBe(60);
    expect(dependencyPoints(f('maybe-private', 5))).toBe(20);
    expect(dependencyPoints(f('new', 1))).toBe(15);
    expect(dependencyPoints(f('new', 4))).toBe(25);
    expect(dependencyPoints([...f('missing', 1), ...f('maybe-private', 2), ...f('new', 2)])).toBe(85);
  });
});
