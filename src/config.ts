import { parse } from 'yaml';
import type { GitHubClient, Logger, SignalId } from './types';

export interface Config {
  /** A score at or above `medium` is medium risk; at or above `high` is high risk. */
  thresholds: { medium: number; high: number };
  /** Multiplies each signal's points. 0 turns a signal off. */
  weights: Record<SignalId, number>;
  /** Extra globs treated as sensitive, on top of the built-in ones. */
  sensitivePaths: string[];
  /** Extra globs left out of the review, on top of lock files, dist/ and the like. */
  ignorePaths: string[];
  /** Package names (globs) never looked up on public registries, such as internal ones. */
  privatePackages: string[];
  /** Multiplies the score when the PR was ("yes") or probably was ("likely") written with AI. */
  aiMultiplier: { yes: number; likely: number };
}

export const SIGNAL_IDS: readonly SignalId[] = ['size', 'tests', 'sensitive', 'secrets', 'duplication', 'dependencies'];

export function defaultConfig(): Config {
  return {
    thresholds: { medium: 30, high: 60 },
    weights: { size: 1, tests: 1, sensitive: 1, secrets: 1, duplication: 1, dependencies: 1 },
    sensitivePaths: [],
    ignorePaths: [],
    privatePackages: [],
    aiMultiplier: { yes: 1.25, likely: 1.1 },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readNumbers<K extends string>(
  value: unknown,
  key: string,
  allowed: readonly K[],
  range: [number, number],
  target: Record<K, number>,
  warnings: string[],
): void {
  if (!isRecord(value)) {
    warnings.push(`"${key}" must be a mapping; ignored.`);
    return;
  }
  for (const [name, n] of Object.entries(value)) {
    if (!(allowed as readonly string[]).includes(name)) {
      warnings.push(`Unknown key "${key}.${name}"; expected one of: ${allowed.join(', ')}.`);
    } else if (typeof n !== 'number' || !Number.isFinite(n) || n < range[0] || n > range[1]) {
      warnings.push(`"${key}.${name}" must be a number from ${range[0]} to ${range[1]}; ignored.`);
    } else {
      target[name as K] = n;
    }
  }
}

function readGlobs(value: unknown, key: string, warnings: string[]): string[] {
  if (Array.isArray(value) && value.every((v) => typeof v === 'string' && v.trim() !== '')) {
    return value.map((v: string) => v.trim());
  }
  warnings.push(`"${key}" must be a list of glob patterns; ignored.`);
  return [];
}

/** Reads `.github/kod-bekcisi.yml`. Bad values are reported and replaced by defaults, never fatal. */
export function parseConfig(text: string): { config: Config; warnings: string[] } {
  const config = defaultConfig();
  const warnings: string[] = [];

  let raw: unknown;
  try {
    raw = parse(text);
  } catch (error) {
    const reason = error instanceof Error ? error.message.split('\n')[0] : String(error);
    return { config, warnings: [`Could not parse the file (${reason}); using defaults.`] };
  }
  if (raw === null || raw === undefined) return { config, warnings };
  if (!isRecord(raw)) return { config, warnings: ['The file must be a YAML mapping; using defaults.'] };

  for (const [key, value] of Object.entries(raw)) {
    switch (key) {
      case 'thresholds':
        readNumbers(value, key, ['medium', 'high'] as const, [1, 100], config.thresholds, warnings);
        break;
      case 'weights':
        readNumbers(value, key, SIGNAL_IDS, [0, 5], config.weights, warnings);
        break;
      case 'sensitive-paths':
        config.sensitivePaths = readGlobs(value, key, warnings);
        break;
      case 'ignore-paths':
        config.ignorePaths = readGlobs(value, key, warnings);
        break;
      case 'private-packages':
        config.privatePackages = readGlobs(value, key, warnings);
        break;
      case 'ai-multiplier':
        readNumbers(value, key, ['yes', 'likely'] as const, [1, 3], config.aiMultiplier, warnings);
        break;
      default:
        warnings.push(`Unknown key "${key}"; ignored.`);
    }
  }

  if (config.thresholds.medium >= config.thresholds.high) {
    warnings.push('"thresholds.medium" must be lower than "thresholds.high"; using the default thresholds.');
    config.thresholds = defaultConfig().thresholds;
  }
  return { config, warnings };
}

/** Loads the config from the base commit, so a pull request cannot loosen its own review. */
export async function loadConfig(client: GitHubClient, path: string, ref: string, logger: Logger): Promise<Config> {
  let text: string | null;
  try {
    text = await client.getFileContent(path, ref);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    logger.warning(`Could not read ${path} (${reason}); using the default settings.`);
    return defaultConfig();
  }
  if (text === null) {
    logger.info(`No ${path} on the base branch; using the default settings.`);
    return defaultConfig();
  }
  const { config, warnings } = parseConfig(text);
  for (const warning of warnings) logger.warning(`${path}: ${warning}`);
  return config;
}
