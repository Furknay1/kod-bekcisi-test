import picomatch from 'picomatch';
import type { SensitiveCategory } from './types';

/** Generated or vendored files that say little about review risk. */
const DEFAULT_IGNORED = [
  /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|poetry\.lock|Pipfile\.lock|uv\.lock|Cargo\.lock|go\.sum|Gemfile\.lock|composer\.lock)$/,
  /^(dist|build|out)\//,
  /(^|\/)(vendor|node_modules)\//,
  /\.min\.(js|css)$/,
  /\.(snap|map)$/,
];

const TEST_FILE = [
  /(^|\/)(__tests__|tests?|specs?)\//i,
  /\.(test|spec)\.[cm]?[jt]sx?$/i,
  /_test\.(go|py)$/,
  /(^|\/)test_[^/]*\.py$/,
  /(Test|Tests|Spec)\.(java|kt|cs|scala|swift)$/,
  /_spec\.rb$/,
];

const CODE_FILE =
  /\.(c|cc|cpp|cs|cjs|cts|dart|ex|exs|go|h|hpp|java|js|jsx|kt|kts|lua|mjs|mts|php|py|rb|rs|scala|sh|svelte|swift|ts|tsx|vue)$/i;

/** Matched against whole words in the path, so `AuthService.ts` counts and `authors.ts` does not. */
const SENSITIVE_WORDS: [SensitiveCategory, Set<string>][] = [
  [
    'auth',
    new Set([
      'auth', 'authn', 'authz', 'authentication', 'authorization', 'authorize', 'login', 'logout', 'signin',
      'signup', 'session', 'sessions', 'password', 'passwords', 'passwd', 'jwt', 'oauth', 'sso', 'saml',
      'permission', 'permissions', 'rbac', 'acl', 'credential', 'credentials',
    ]),
  ],
  [
    'payment',
    new Set([
      'payment', 'payments', 'billing', 'checkout', 'invoice', 'invoices', 'stripe', 'paypal', 'iyzico',
      'subscription', 'subscriptions', 'wallet', 'refund', 'refunds',
    ]),
  ],
];

const SENSITIVE_PATTERNS: [SensitiveCategory, RegExp][] = [
  ['migration', /(^|\/)(migrations?|migrate|alembic)\/|\.sql$|(^|\/)schema\.prisma$/i],
  ['ci', /^\.github\/(workflows|actions)\/|(^|\/)\.gitlab-ci\.ya?ml$|^\.circleci\/|(^|\/)Jenkinsfile$|(^|\/)azure-pipelines\.ya?ml$/i],
  ['infra', /(^|\/)(Dockerfile[^/]*|docker-compose[^/]*\.ya?ml|compose\.ya?ml)$|\.tf$|(^|\/)(k8s|kubernetes|helm|charts|terraform)\//i],
  [
    'dependencies',
    /(^|\/)(package\.json|requirements[^/]*\.txt|pyproject\.toml|Pipfile|setup\.py|go\.mod|Cargo\.toml|Gemfile|pom\.xml|build\.gradle(\.kts)?|composer\.json)$/i,
  ],
];

function words(path: string): string[] {
  return path
    .split(/[/_.\-\s]+|(?<=[a-z0-9])(?=[A-Z])/)
    .map((w) => w.toLowerCase().replace(/\d+$/, ''))
    .filter(Boolean);
}

export function isTestFile(path: string): boolean {
  return TEST_FILE.some((re) => re.test(path));
}

export function isCodeFile(path: string): boolean {
  return CODE_FILE.test(path);
}

function globMatcher(globs: string[]): (path: string) => boolean {
  if (globs.length === 0) return () => false;
  const match = picomatch(globs, { dot: true });
  return (path) => match(path);
}

export interface PathRules {
  isIgnored(path: string): boolean;
  sensitiveCategory(path: string): SensitiveCategory | null;
}

/** Built-in path rules extended by the repository's own globs. */
export function createPathRules(options: { ignorePaths: string[]; sensitivePaths: string[] }): PathRules {
  const ignoredByConfig = globMatcher(options.ignorePaths);
  const sensitiveByConfig = globMatcher(options.sensitivePaths);

  return {
    isIgnored: (path) => DEFAULT_IGNORED.some((re) => re.test(path)) || ignoredByConfig(path),
    sensitiveCategory(path) {
      const pathWords = words(path);
      for (const [category, set] of SENSITIVE_WORDS) {
        if (pathWords.some((w) => set.has(w))) return category;
      }
      for (const [category, re] of SENSITIVE_PATTERNS) {
        if (re.test(path)) return category;
      }
      return sensitiveByConfig(path) ? 'custom' : null;
    },
  };
}
