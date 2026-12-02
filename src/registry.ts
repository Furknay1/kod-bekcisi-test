import type { AddedDependency, DependencyFinding, Signal, UncheckedDependencies } from './types';

export interface RegistryResponse {
  status: number;
  body?: unknown;
  /** The document was larger than we read; only long-established packages have documents that big. */
  tooLarge?: boolean;
}

/** Fetches a registry document. Injected so tests never touch the network. */
export type RegistryFetch = (url: string) => Promise<RegistryResponse>;

export const REQUEST_TIMEOUT_MS = 5000;
const MAX_BODY_BYTES = 2 * 1024 * 1024;

/** Real fetcher: only the URL (the package name) leaves the runner. */
export const fetchRegistry: RegistryFetch = async (url) => {
  const response = await fetch(url, {
    headers: { accept: 'application/json', 'user-agent': 'kod-bekcisi (GitHub Action)' },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    return { status: response.status };
  }

  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > MAX_BODY_BYTES) {
      await response.body.cancel().catch(() => {});
      return { status: response.status, tooLarge: true };
    }
    chunks.push(chunk);
  }
  return { status: response.status, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) };
};

export function registryUrl(dep: Pick<AddedDependency, 'ecosystem' | 'name'>): string {
  return dep.ecosystem === 'npm'
    ? `https://registry.npmjs.org/${encodeURIComponent(dep.name).replace(/^%40/, '@')}`
    : `https://pypi.org/pypi/${encodeURIComponent(dep.name)}/json`;
}

export const NEW_PACKAGE_DAYS = 30;
export const MAX_LOOKUPS = 20;
const CONCURRENCY = 4;
const DAY_MS = 24 * 60 * 60 * 1000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** When the package was first published, or null when the document does not say. */
function firstPublished(dep: AddedDependency, body: unknown): Date | null {
  if (!isRecord(body)) return null;
  let earliest: number | null = null;
  const consider = (value: unknown) => {
    const t = typeof value === 'string' ? Date.parse(value) : NaN;
    if (!Number.isNaN(t) && (earliest === null || t < earliest)) earliest = t;
  };
  if (dep.ecosystem === 'npm') {
    if (isRecord(body['time'])) consider(body['time']['created']);
  } else if (isRecord(body['releases'])) {
    for (const files of Object.values(body['releases'])) {
      if (Array.isArray(files)) for (const f of files) if (isRecord(f)) consider(f['upload_time_iso_8601']);
    }
  }
  return earliest === null ? null : new Date(earliest);
}

/** npm keeps a stub for unpublished packages: it answers 200 but nothing can be installed. */
function isUnpublished(dep: AddedDependency, body: unknown): boolean {
  if (dep.ecosystem !== 'npm' || !isRecord(body)) return false;
  const versions = body['versions'];
  return isRecord(body['time']) && 'unpublished' in body['time'] && (!isRecord(versions) || Object.keys(versions).length === 0);
}

type Lookup = { finding: DependencyFinding | null } | { unreachable: true };

async function lookup(dep: AddedDependency, fetcher: RegistryFetch, now: Date): Promise<Lookup> {
  let response: RegistryResponse;
  try {
    response = await fetcher(registryUrl(dep));
  } catch {
    return { unreachable: true };
  }
  if (response.status === 404) {
    const scoped = dep.ecosystem === 'npm' && dep.name.startsWith('@');
    return { finding: { ...dep, status: scoped ? 'maybe-private' : 'missing' } };
  }
  if (response.status < 200 || response.status >= 300) return { unreachable: true };
  if (response.tooLarge) return { finding: null };
  if (isUnpublished(dep, response.body)) return { finding: { ...dep, status: 'missing' } };

  const published = firstPublished(dep, response.body);
  if (!published) return { finding: null };
  const ageDays = Math.max(0, Math.floor((now.getTime() - published.getTime()) / DAY_MS));
  return { finding: ageDays < NEW_PACKAGE_DAYS ? { ...dep, status: 'new', ageDays } : null };
}

/** Points: a missing package is high risk on its own; private-looking and brand-new ones add a little each. */
export function dependencyPoints(findings: DependencyFinding[]): number {
  const count = (status: DependencyFinding['status']) => findings.filter((f) => f.status === status).length;
  const missing = count('missing') > 0 ? 60 : 0;
  const maybePrivate = Math.min(20, 10 * count('maybe-private'));
  const fresh = Math.min(25, 15 * count('new'));
  return Math.min(85, missing + maybePrivate + fresh);
}

/** Looks up added packages on npm and PyPI. Registry trouble is reported, never fatal. */
export async function checkDependencies(
  deps: AddedDependency[],
  fetcher: RegistryFetch,
  now: Date,
): Promise<{ signal: Extract<Signal, { id: 'dependencies' }>; unchecked: UncheckedDependencies }> {
  const queue = deps.slice(0, MAX_LOOKUPS);
  const results: Lookup[] = new Array(queue.length);
  let next = 0;
  const worker = async () => {
    while (next < queue.length) {
      const i = next++;
      results[i] = await lookup(queue[i]!, fetcher, now);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));

  const findings: DependencyFinding[] = [];
  const unreachable: AddedDependency[] = [];
  results.forEach((r, i) => {
    if ('unreachable' in r) unreachable.push(queue[i]!);
    else if (r.finding) findings.push(r.finding);
  });
  return {
    signal: { id: 'dependencies', points: dependencyPoints(findings), findings },
    unchecked: { unreachable, overLimit: Math.max(0, deps.length - MAX_LOOKUPS) },
  };
}
