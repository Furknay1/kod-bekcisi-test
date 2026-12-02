import picomatch from 'picomatch';
import { parse as parseToml } from 'smol-toml';
import type { PathRules } from './paths';
import type { AddedDependency, Ecosystem, GitHubClient, Logger, PullRequestData } from './types';

export type ManifestKind = 'package.json' | 'requirements' | 'pyproject';

/** A dependency as written in a manifest. `raw` is how it is spelled there, for finding its line. */
export interface DeclaredDependency {
  ecosystem: Ecosystem;
  name: string;
  raw: string;
}

export function manifestKind(path: string): ManifestKind | null {
  const base = path.slice(path.lastIndexOf('/') + 1);
  if (base === 'package.json') return 'package.json';
  if (base === 'pyproject.toml') return 'pyproject';
  if (/^requirements[\w.-]*\.txt$/i.test(base) || /(^|\/)requirements\/[^/]+\.txt$/i.test(path)) return 'requirements';
  return null;
}

/** PEP 503: PyPI treats `Foo_Bar`, `foo-bar` and `foo.bar` as the same project. */
export function normalizePypiName(name: string): string {
  return name.toLowerCase().replace(/[-_.]+/g, '-');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// ---------- npm ----------

const NPM_SECTIONS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];
/** Specs that do not come from the npm registry: local paths, git, tarball URLs, workspaces. */
const NPM_NON_REGISTRY = /^(file|link|portal|workspace|git(\+[a-z]+)?|github|gitlab|bitbucket|gist|https?):|^[./~]/i;
/** `user/repo` or `user/repo#ref`: GitHub shorthand. */
const NPM_GITHUB_SHORTHAND = /^[^@\s:/][^\s:]*\/[^\s:]+$/;
const NPM_ALIAS = /^npm:((?:@[^/@\s]+\/)?[^@\s]+)/i;

export function parsePackageJson(text: string): DeclaredDependency[] {
  const data: unknown = JSON.parse(text);
  if (!isRecord(data)) throw new Error('package.json is not a JSON object');
  const result: DeclaredDependency[] = [];
  for (const section of NPM_SECTIONS) {
    const deps = data[section];
    if (!isRecord(deps)) continue;
    for (const [key, spec] of Object.entries(deps)) {
      if (typeof spec !== 'string') continue;
      const s = spec.trim();
      const alias = NPM_ALIAS.exec(s);
      if (alias) {
        // "my-name": "npm:real-package@^1" installs real-package.
        result.push({ ecosystem: 'npm', name: alias[1]!, raw: key });
        continue;
      }
      if (NPM_NON_REGISTRY.test(s) || NPM_GITHUB_SHORTHAND.test(s)) continue;
      result.push({ ecosystem: 'npm', name: key, raw: key });
    }
  }
  return result;
}

// ---------- Python ----------

const PEP508_NAME = /^\s*([A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?)/;
/** `name @ url` and `name[extra] @ url`: a direct reference, not a PyPI release. */
const PEP508_DIRECT = /^\s*[A-Za-z0-9._-]+\s*(\[[^\]]*\])?\s*@/;

function pep508(spec: string): DeclaredDependency | null {
  if (PEP508_DIRECT.test(spec) || spec.includes('://')) return null;
  const match = PEP508_NAME.exec(spec);
  return match ? { ecosystem: 'pypi', name: normalizePypiName(match[1]!), raw: match[1]! } : null;
}

export function parseRequirements(text: string): DeclaredDependency[] {
  const result: DeclaredDependency[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/(^|\s)#.*$/, '').trim();
    // Options (-r, -e, --index-url), local paths and URLs are not PyPI names.
    if (line === '' || /^[-./~]/.test(line) || /^git\+/i.test(line)) continue;
    const dep = pep508(line);
    if (dep) result.push(dep);
  }
  return result;
}

function pep508List(value: unknown): DeclaredDependency[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((v) => (typeof v === 'string' ? (pep508(v) ?? []) : []));
}

/** Poetry tables: `name = "^1.0"` or `name = { version = "^1.0" }`; path, git and url entries are skipped. */
function poetryTable(value: unknown): DeclaredDependency[] {
  if (!isRecord(value)) return [];
  const local = (v: unknown) => isRecord(v) && ['path', 'git', 'url', 'file'].some((k) => k in v);
  return Object.entries(value).flatMap(([name, spec]) => {
    if (name.toLowerCase() === 'python') return [];
    if (local(spec) || (Array.isArray(spec) && spec.some(local))) return [];
    return [{ ecosystem: 'pypi' as const, name: normalizePypiName(name), raw: name }];
  });
}

export function parsePyproject(text: string): DeclaredDependency[] {
  const data = parseToml(text) as Record<string, unknown>;
  const result: DeclaredDependency[] = [];

  const project = data['project'];
  if (isRecord(project)) {
    result.push(...pep508List(project['dependencies']));
    const optional = project['optional-dependencies'];
    if (isRecord(optional)) for (const list of Object.values(optional)) result.push(...pep508List(list));
  }
  // PEP 735 dependency groups; `{ include-group = "x" }` entries are not packages.
  const groups = data['dependency-groups'];
  if (isRecord(groups)) for (const list of Object.values(groups)) result.push(...pep508List(list));

  const tool = data['tool'];
  const poetry = isRecord(tool) ? tool['poetry'] : undefined;
  if (isRecord(poetry)) {
    result.push(...poetryTable(poetry['dependencies']), ...poetryTable(poetry['dev-dependencies']));
    const poetryGroups = poetry['group'];
    if (isRecord(poetryGroups)) {
      for (const group of Object.values(poetryGroups)) {
        if (isRecord(group)) result.push(...poetryTable(group['dependencies']));
      }
    }
  }
  return result;
}

export function parseManifest(kind: ManifestKind, text: string): DeclaredDependency[] {
  switch (kind) {
    case 'package.json':
      return parsePackageJson(text);
    case 'requirements':
      return parseRequirements(text);
    case 'pyproject':
      return parsePyproject(text);
  }
}

// ---------- What the pull request adds ----------

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** First line where the dependency is declared, 1-based. */
function findLine(text: string, kind: ManifestKind, raw: string): number | undefined {
  const name = escapeRegExp(raw);
  const pattern =
    kind === 'package.json'
      ? new RegExp(`"${name}"\\s*:`)
      : new RegExp(`(^|[^A-Za-z0-9._-])${name}($|[^A-Za-z0-9._-])`, 'i');
  const index = text.split(/\r?\n/).findIndex((line) => pattern.test(line));
  return index >= 0 ? index + 1 : undefined;
}

const key = (d: { ecosystem: Ecosystem; name: string }) => `${d.ecosystem}:${d.name}`;

/**
 * Packages declared in a changed manifest at the PR head but not at its base.
 * Each package is listed once, at the first manifest that adds it.
 */
export async function findAddedDependencies(
  client: GitHubClient,
  pr: PullRequestData,
  options: { rules: PathRules; privatePackages: string[] },
  logger: Logger,
): Promise<AddedDependency[]> {
  const isPrivate = options.privatePackages.length ? picomatch(options.privatePackages, { dot: true }) : () => false;
  const added = new Map<string, AddedDependency>();

  for (const file of pr.files) {
    const kind = manifestKind(file.filename);
    if (!kind || file.status === 'removed' || options.rules.isIgnored(file.filename)) continue;

    let head: string | null;
    let base: string | null;
    try {
      head = await client.getFileContent(file.filename, pr.headSha);
      base = file.status === 'added' ? null : await client.getFileContent(file.previousFilename ?? file.filename, pr.baseSha);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      logger.warning(`Could not read ${file.filename} (${reason}); its dependencies were not checked.`);
      continue;
    }
    if (head === null) continue;

    let headDeps: DeclaredDependency[];
    let baseDeps: DeclaredDependency[] = [];
    try {
      headDeps = parseManifest(kind, head);
    } catch (error) {
      const reason = error instanceof Error ? error.message.split('\n')[0] : String(error);
      logger.warning(`Could not parse ${file.filename} (${reason}); its dependencies were not checked.`);
      continue;
    }
    try {
      if (base !== null) baseDeps = parseManifest(kind, base);
    } catch {
      // The base version was broken; treat everything in the new version as added.
    }

    const before = new Set(baseDeps.map(key));
    for (const dep of headDeps) {
      if (before.has(key(dep)) || added.has(key(dep)) || isPrivate(dep.name)) continue;
      const line = findLine(head, kind, dep.raw);
      added.set(key(dep), { ecosystem: dep.ecosystem, name: dep.name, file: file.filename, ...(line ? { line } : {}) });
    }
  }
  return [...added.values()];
}
