import { describe, expect, it } from 'vitest';
import { collectPullRequest } from '../src/collect';
import { defaultConfig } from '../src/config';
import { createPathRules } from '../src/paths';
import {
  duplicationSignal,
  evaluateSignals,
  secretsSignal,
  sensitiveSignal,
  sizeSignal,
  testsSignal,
} from '../src/signals';
import { addedFile, FakeGitHub, file, payload } from './fakes';

const rules = createPathRules({ ignorePaths: [], sensitivePaths: [] });

// Built from parts so this file never contains a complete credential.
const awsKey = ['AKIA', 'QYLPMN5HHHFPZAM2'].join('');
const githubToken = ['ghp_', 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8'].join('');
const pemHeader = ['-----BEGIN RSA ', 'PRIVATE KEY-----'].join('');
const genericValue = ['q8Zr2LmN', '4vX7pT1s'].join('');

describe('path rules', () => {
  it.each([
    ['src/auth/login.ts', 'auth'],
    ['src/services/AuthService.ts', 'auth'],
    ['app/userSession.py', 'auth'],
    ['src/billing/Invoice.tsx', 'payment'],
    ['db/migrations/0001_init.sql', 'migration'],
    ['.github/workflows/ci.yml', 'ci'],
    ['Dockerfile', 'infra'],
    ['deploy/main.tf', 'infra'],
    ['package.json', 'dependencies'],
    ['backend/requirements-dev.txt', 'dependencies'],
  ])('%s is %s', (path, category) => {
    expect(rules.sensitiveCategory(path)).toBe(category);
  });

  it.each(['src/authors.ts', 'src/tokenizer.ts', 'README.md', 'src/components/Button.tsx'])(
    '%s is not sensitive',
    (path) => {
      expect(rules.sensitiveCategory(path)).toBeNull();
    },
  );

  it.each(['package-lock.json', 'web/yarn.lock', 'dist/index.js', 'vendor/lib/x.go', 'app.min.js', 'a/__snapshots__/b.snap'])(
    'ignores %s by default',
    (path) => {
      expect(rules.isIgnored(path)).toBe(true);
    },
  );

  it('adds globs from the settings', () => {
    const custom = createPathRules({ ignorePaths: ['generated/**'], sensitivePaths: ['src/core/**'] });
    expect(custom.sensitiveCategory('src/core/engine.ts')).toBe('custom');
    expect(custom.isIgnored('generated/api.ts')).toBe(true);
    expect(custom.isIgnored('src/api.ts')).toBe(false);
  });
});

describe('sizeSignal', () => {
  it('scores changed lines and file count', () => {
    expect(sizeSignal([file('a.ts', 60, 40)]).points).toBe(0);
    expect(sizeSignal([file('a.ts', 500, 50)]).points).toBe(10);
    expect(sizeSignal([file('a.ts', 5000, 0)]).points).toBe(20);
    const many = Array.from({ length: 26 }, (_, i) => file(`f${i}.ts`, 1));
    expect(sizeSignal(many)).toMatchObject({ points: 3, files: 26, lines: 26 });
  });
});

describe('testsSignal', () => {
  it('flags new code without test changes', () => {
    expect(testsSignal([file('src/a.ts', 150)]).points).toBe(20);
    expect(testsSignal([file('src/a.ts', 50)]).points).toBe(10);
    expect(testsSignal([file('src/a.ts', 10)]).points).toBe(0);
    expect(testsSignal([file('src/a.ts', 150), file('src/a.test.ts', 30)]).points).toBe(0);
    expect(testsSignal([file('docs/guide.md', 500)]).points).toBe(0);
  });

  it('flags deleted tests, capped at 25 overall', () => {
    const removed = file('tests/test_api.py', 0, 80, { status: 'removed' });
    expect(testsSignal([removed])).toMatchObject({ points: 15, deletedTests: ['tests/test_api.py'] });
    expect(testsSignal([removed, file('src/api.py', 150)]).points).toBe(25);
  });
});

describe('sensitiveSignal', () => {
  it('gives 10 points per area, up to 30', () => {
    expect(sensitiveSignal([file('src/auth/a.ts'), file('src/auth/b.ts'), file('package.json')], rules)).toEqual({
      id: 'sensitive',
      points: 20,
      hits: [
        { category: 'auth', files: ['src/auth/a.ts', 'src/auth/b.ts'] },
        { category: 'dependencies', files: ['package.json'] },
      ],
    });
    const four = [file('src/auth.ts'), file('src/payments.ts'), file('Dockerfile'), file('go.mod')];
    expect(sensitiveSignal(four, rules).points).toBe(30);
  });
});

describe('secretsSignal', () => {
  it('finds known credential formats with their line numbers', () => {
    const signal = secretsSignal([
      addedFile('src/config.ts', ['const region = "eu";', `const aws = "${awsKey}";`, `token: ${githubToken}`, pemHeader], 20),
    ]);
    expect(signal).toEqual({
      id: 'secrets',
      points: 60,
      hits: [
        { file: 'src/config.ts', line: 21, kind: 'aws-access-key' },
        { file: 'src/config.ts', line: 22, kind: 'github-token' },
        { file: 'src/config.ts', line: 23, kind: 'private-key' },
      ],
    });
    expect(JSON.stringify(signal)).not.toContain(awsKey);
  });

  it('finds generic hard-coded secrets but skips placeholders', () => {
    const signal = secretsSignal([
      addedFile('app.py', [
        `API_KEY = "${genericValue}"`,
        'API_KEY = "your-api-key-here"',
        'password = "<password>"',
        'token = "${{ secrets.TOKEN }}"',
        'secret = os.environ["SECRET"]',
      ]),
    ]);
    expect(signal).toMatchObject({ hits: [{ file: 'app.py', line: 1, kind: 'generic-secret' }] });
    expect(signal).toMatchObject({ points: 60 });
    expect(JSON.stringify(signal)).not.toContain(genericValue);
  });

  it('only looks at added lines', () => {
    const removed = { ...file('a.ts', 0, 1), patch: `@@ -1,1 +0,0 @@\n-const k = "${awsKey}";` };
    expect(secretsSignal([removed]).points).toBe(0);
  });
});

describe('duplicationSignal', () => {
  const block = [
    'const user = await db.users.findOne({ id });',
    'if (!user) throw new NotFoundError("user");',
    'const orders = await db.orders.find({ userId: user.id });',
    'const total = orders.reduce((n, o) => n + o.amount, 0);',
    'logger.info("total computed", { total });',
    'return { user, orders, total };',
  ];

  it('finds the same block added in two files', () => {
    const signal = duplicationSignal([
      addedFile('src/a.ts', ['// a', ...block], 1),
      addedFile('src/b.ts', [...block, 'export default handler;'], 40),
    ]);
    expect(signal).toEqual({
      id: 'duplication',
      points: 10,
      blocks: [{ length: 6, locations: [{ file: 'src/a.ts', line: 2 }, { file: 'src/b.ts', line: 40 }] }],
    });
  });

  it('ignores short lines and unique code', () => {
    const braces = Array.from({ length: 20 }, () => '}');
    const unique = Array.from({ length: 20 }, (_, i) => `export const value${i} = compute(${i});`);
    expect(duplicationSignal([addedFile('a.ts', braces), addedFile('b.ts', unique)]).points).toBe(0);
  });
});

describe('evaluateSignals', () => {
  it('skips ignored files except for the secret scan', async () => {
    const gh = new FakeGitHub();
    const filler = Array.from({ length: 2000 }, (_, i) => `var v${i}=${i};`);
    gh.files = [addedFile('dist/index.js', [`var k="${awsKey}";`, ...filler])];
    const pr = await collectPullRequest(gh, payload());

    const byId = Object.fromEntries(evaluateSignals(pr, defaultConfig()).map((s) => [s.id, s]));
    expect(byId.secrets!.points).toBe(60);
    expect(byId.size).toMatchObject({ points: 0, lines: 0, files: 0 });
    expect(byId.tests!.points).toBe(0);
  });
});
