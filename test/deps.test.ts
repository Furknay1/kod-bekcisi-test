import { describe, expect, it } from 'vitest';
import { collectPullRequest } from '../src/collect';
import {
  findAddedDependencies,
  manifestKind,
  normalizePypiName,
  parsePackageJson,
  parsePyproject,
  parseRequirements,
} from '../src/deps';
import { createPathRules } from '../src/paths';
import { BASE_SHA, FakeGitHub, file, payload } from './fakes';

const HEAD_SHA = payload().head.sha;
const names = (deps: { name: string }[]) => deps.map((d) => d.name);

describe('manifestKind', () => {
  it.each([
    ['package.json', 'package.json'],
    ['apps/web/package.json', 'package.json'],
    ['requirements.txt', 'requirements'],
    ['requirements-dev.txt', 'requirements'],
    ['requirements/base.txt', 'requirements'],
    ['pyproject.toml', 'pyproject'],
    ['package-lock.json', null],
    ['src/requirements.py', null],
  ])('%s → %s', (path, kind) => {
    expect(manifestKind(path)).toBe(kind);
  });
});

describe('parsePackageJson', () => {
  it('reads all dependency sections and skips non-registry specs', () => {
    const deps = parsePackageJson(
      JSON.stringify({
        name: 'app',
        dependencies: {
          react: '^19.0.0',
          '@acme/ui': '2.x',
          local: 'file:../local',
          linked: 'link:../linked',
          ws: 'workspace:*',
          fromGit: 'git+https://github.com/a/b.git',
          shorthand: 'acme/widget#v1',
          tarball: 'https://example.com/x.tgz',
          renamed: 'npm:real-package@^1.0.0',
          scopedAlias: 'npm:@scope/thing@2',
        },
        devDependencies: { vitest: 'latest' },
        optionalDependencies: { fsevents: '*' },
        peerDependencies: { typescript: '>=5 <8' },
      }),
    );
    expect(names(deps)).toEqual(['react', '@acme/ui', 'real-package', '@scope/thing', 'vitest', 'fsevents', 'typescript']);
    expect(deps.every((d) => d.ecosystem === 'npm')).toBe(true);
  });

  it('throws on broken JSON so the caller can skip the file', () => {
    expect(() => parsePackageJson('{ "dependencies": ')).toThrow();
  });
});

describe('parseRequirements', () => {
  it('reads names and skips options, paths and URLs', () => {
    const deps = parseRequirements(
      [
        '# comment',
        'Django>=5.0  # web',
        'requests[socks]==2.32.0',
        'Flask_Login ; python_version >= "3.10"',
        '-r base.txt',
        '-e .',
        './libs/local',
        'git+https://github.com/a/b.git#egg=b',
        'mypkg @ https://example.com/mypkg.whl',
        '',
      ].join('\n'),
    );
    expect(names(deps)).toEqual(['django', 'requests', 'flask-login']);
    expect(deps[2]!.raw).toBe('Flask_Login');
  });
});

describe('parsePyproject', () => {
  it('reads PEP 621, dependency groups and Poetry tables', () => {
    const deps = parsePyproject(
      [
        '[project]',
        'name = "app"',
        'dependencies = ["httpx>=0.27", "local @ file:///tmp/x"]',
        '[project.optional-dependencies]',
        'cli = ["Rich"]',
        '[dependency-groups]',
        'test = ["pytest", { include-group = "lint" }]',
        '[tool.poetry.dependencies]',
        'python = "^3.12"',
        'pydantic = "^2"',
        'mylib = { path = "../mylib" }',
        'gitlib = { git = "https://github.com/a/b.git" }',
        '[tool.poetry.group.dev.dependencies]',
        'Black = { version = "^24" }',
      ].join('\n'),
    );
    expect(names(deps)).toEqual(['httpx', 'rich', 'pytest', 'pydantic', 'black']);
  });

  it('normalises PyPI names', () => {
    expect(normalizePypiName('Zope.Interface__x')).toBe('zope-interface-x');
  });
});

describe('findAddedDependencies', () => {
  function setup() {
    const gh = new FakeGitHub();
    const log = { infos: [] as string[], warnings: [] as string[] };
    const logger = { info: (m: string) => log.infos.push(m), warning: (m: string) => log.warnings.push(m) };
    const find = async (privatePackages: string[] = [], ignorePaths: string[] = []) =>
      findAddedDependencies(
        gh,
        await collectPullRequest(gh, payload()),
        { rules: createPathRules({ ignorePaths, sensitivePaths: [] }), privatePackages },
        logger,
      );
    return { gh, log, find };
  }

  const pkg = (deps: Record<string, string>) =>
    JSON.stringify({ name: 'app', dependencies: deps }, null, 2);

  it('returns only what the PR adds, with the line it is on', async () => {
    const { gh, find } = setup();
    gh.files = [file('package.json', 2, 0)];
    gh.contents[`${BASE_SHA}:package.json`] = pkg({ react: '^19' });
    gh.contents[`${HEAD_SHA}:package.json`] = pkg({ react: '^19', 'left-padx': '^1', '@acme/ui': '^2' });

    expect(await find()).toEqual([
      { ecosystem: 'npm', name: 'left-padx', file: 'package.json', line: 5 },
      { ecosystem: 'npm', name: '@acme/ui', file: 'package.json', line: 6 },
    ]);
  });

  it('treats every entry of a new manifest as added and lists each package once', async () => {
    const { gh, find } = setup();
    gh.files = [
      file('requirements.txt', 2, 0, { status: 'added' }),
      file('requirements-dev.txt', 1, 0, { status: 'added' }),
    ];
    gh.contents[`${HEAD_SHA}:requirements.txt`] = 'flask\nrequests==2\n';
    gh.contents[`${HEAD_SHA}:requirements-dev.txt`] = 'Flask\npytest\n';

    expect(await find()).toEqual([
      { ecosystem: 'pypi', name: 'flask', file: 'requirements.txt', line: 1 },
      { ecosystem: 'pypi', name: 'requests', file: 'requirements.txt', line: 2 },
      { ecosystem: 'pypi', name: 'pytest', file: 'requirements-dev.txt', line: 2 },
    ]);
  });

  it('reads the old version of a renamed manifest', async () => {
    const { gh, find } = setup();
    gh.files = [file('app/requirements.txt', 1, 0, { status: 'renamed', previousFilename: 'requirements.txt' })];
    gh.contents[`${BASE_SHA}:requirements.txt`] = 'flask\n';
    gh.contents[`${HEAD_SHA}:app/requirements.txt`] = 'flask\nhttpx\n';
    expect(names(await find())).toEqual(['httpx']);
  });

  it('skips private packages, ignored paths and removed manifests', async () => {
    const { gh, find } = setup();
    gh.files = [
      file('package.json', 2, 0, { status: 'added' }),
      file('vendor/lib/package.json', 1, 0, { status: 'added' }),
      file('old/requirements.txt', 0, 3, { status: 'removed' }),
    ];
    gh.contents[`${HEAD_SHA}:package.json`] = pkg({ '@acme/ui': '^2', 'internal-tool': '1', zod: '^4' });
    gh.contents[`${HEAD_SHA}:vendor/lib/package.json`] = pkg({ whatever: '1' });

    expect(names(await find(['@acme/*', 'internal-*']))).toEqual(['zod']);
  });

  it('warns and skips a manifest it cannot parse', async () => {
    const { gh, log, find } = setup();
    gh.files = [file('package.json', 1, 0, { status: 'added' }), file('requirements.txt', 1, 0, { status: 'added' })];
    gh.contents[`${HEAD_SHA}:package.json`] = '{ broken';
    gh.contents[`${HEAD_SHA}:requirements.txt`] = 'httpx\n';

    expect(names(await find())).toEqual(['httpx']);
    expect(log.warnings[0]).toMatch(/^Could not parse package\.json/);
  });

  it('warns when a manifest cannot be read', async () => {
    const { gh, log, find } = setup();
    gh.files = [file('package.json', 1, 0)];
    gh.contentError = 500;
    expect(await find()).toEqual([]);
    expect(log.warnings[0]).toContain('Could not read package.json (HTTP 500)');
  });
});
