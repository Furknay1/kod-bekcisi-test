import { detectAi } from './ai';
import { collectPullRequest } from './collect';
import { upsertComment } from './comment';
import { loadConfig, type Config } from './config';
import { findAddedDependencies } from './deps';
import { httpStatus } from './github';
import { parseLanguage } from './i18n';
import { applyRiskLabel } from './labels';
import { createPathRules } from './paths';
import { checkDependencies, fetchRegistry, type RegistryFetch } from './registry';
import { renderComment } from './render';
import { assessRisk, parseFailOn, reaches } from './score';
import { evaluateSignals } from './signals';
import type {
  AiVerdict,
  GitHubClient,
  Logger,
  PullRequestData,
  PullRequestPayload,
  RiskLevel,
  Signal,
  UncheckedDependencies,
} from './types';

export type { Logger } from './types';

export const SUPPORTED_EVENTS = ['pull_request', 'pull_request_target'] as const;
export const DEFAULT_CONFIG_PATH = '.github/kod-bekcisi.yml';

/** Raw action inputs. Missing values fall back to the defaults in action.yml. */
export interface RunInputs {
  language?: string;
  failOn?: string;
  addLabel?: string;
  configPath?: string;
}

export interface RunOptions {
  eventName: string;
  payload: { pull_request?: unknown };
  inputs: RunInputs;
  client: GitHubClient;
  logger: Logger;
  /** Looks up packages on npm and PyPI; tests pass a fake. */
  registry?: RegistryFetch;
  /** Current time, for package ages. */
  now?: Date;
}

export interface Review {
  body: string;
  score: number;
  level: RiskLevel;
  ai: AiVerdict;
  /** Set when the `fail-on` threshold was reached; the caller should fail the check with it. */
  failMessage: string | null;
}

export type RunResult =
  | { status: 'skipped'; reason: string }
  | ({ status: 'commented'; commentId: number; created: boolean } & Review)
  | ({ status: 'comment-failed'; reason: string } & Review);

function parseBoolean(value: string | undefined, name: string, logger: Logger): boolean {
  const v = (value ?? '').trim().toLowerCase();
  if (v === '' || v === 'true') return true;
  if (v === 'false') return false;
  logger.warning(`Input "${name}" must be true or false, got "${value}"; using true.`);
  return true;
}

async function dependencyCheck(
  pr: PullRequestData,
  config: Config,
  options: Pick<RunOptions, 'client' | 'logger' | 'registry' | 'now'>,
): Promise<{ signal: Signal; unchecked: UncheckedDependencies } | null> {
  const { client, logger } = options;
  if (config.weights.dependencies === 0) return null;
  const added = await findAddedDependencies(
    client,
    pr,
    { rules: createPathRules(config), privatePackages: config.privatePackages },
    logger,
  );
  if (added.length === 0) return null;
  const result = await checkDependencies(added, options.registry ?? fetchRegistry, options.now ?? new Date());
  const { unreachable, overLimit } = result.unchecked;
  logger.info(
    `Dependencies: ${added.length} added, ${result.signal.findings.length} flagged` +
      `${unreachable.length ? `, ${unreachable.length} unreachable` : ''}${overLimit ? `, ${overLimit} over the limit` : ''}.`,
  );
  return result;
}

export async function run(options: RunOptions): Promise<RunResult> {
  const { eventName, payload, inputs, client, logger } = options;
  if (!(SUPPORTED_EVENTS as readonly string[]).includes(eventName) || !payload.pull_request) {
    const reason = `Event "${eventName}" is not a pull request event; nothing to review.`;
    logger.info(reason);
    return { status: 'skipped', reason };
  }

  let lang = parseLanguage(inputs.language ?? '');
  if (!lang) {
    logger.warning(`Unknown language "${inputs.language}"; falling back to English. Supported: en, tr.`);
    lang = 'en';
  }
  let failOn = parseFailOn(inputs.failOn ?? '');
  if (failOn === undefined) {
    logger.warning(`Unknown fail-on "${inputs.failOn}"; the check will not fail. Supported: none, medium, high.`);
    failOn = null;
  }
  const addLabel = parseBoolean(inputs.addLabel, 'add-label', logger);
  const configPath = inputs.configPath?.trim() || DEFAULT_CONFIG_PATH;

  const pr = await collectPullRequest(client, payload.pull_request as PullRequestPayload);
  logger.info(
    `PR #${pr.number}: ${pr.totals.files} files, +${pr.totals.additions}/-${pr.totals.deletions}, ${pr.totals.commits} commits`,
  );

  const config = await loadConfig(client, configPath, pr.baseSha, logger);
  const ai = detectAi(pr);
  logger.info(`AI authorship: ${ai.verdict}${ai.tools.length ? ` (${ai.tools.join(', ')})` : ''}.`);
  const deps = await dependencyCheck(pr, config, options);
  const signals = [...evaluateSignals(pr, config), ...(deps ? [deps.signal] : [])];
  const risk = assessRisk(signals, config, ai.verdict);
  logger.info(`Risk score ${risk.score}/100 (${risk.level}).`);

  const failed = failOn !== null && reaches(risk.level, failOn);
  const review: Review = {
    body: renderComment(pr, risk, lang, {
      ai,
      failedAt: failed ? failOn : null,
      ...(deps ? { uncheckedDependencies: deps.unchecked } : {}),
    }),
    score: risk.score,
    level: risk.level,
    ai: ai.verdict,
    failMessage: failed ? `Risk level is ${risk.level} (${risk.score}/100), which reaches fail-on: ${failOn}.` : null,
  };

  let result: RunResult;
  try {
    const { id, created } = await upsertComment(client, pr.number, review.body);
    logger.info(`${created ? 'Created' : 'Updated'} comment ${id}.`);
    result = { status: 'commented', commentId: id, created, ...review };
  } catch (error) {
    const status = httpStatus(error);
    // Fork PRs on `pull_request` get a read-only token: report in the job summary instead of failing.
    if (status !== 403 && status !== 404) throw error;
    const reason =
      `Could not write the pull request comment (HTTP ${status}). The token is probably read-only, ` +
      'which is normal for pull requests from forks. The result is in the job summary instead.';
    logger.warning(reason);
    return { status: 'comment-failed', reason, ...review };
  }

  if (addLabel) await applyRiskLabel(client, pr.number, pr.labels, risk.level, lang, logger);
  return result;
}
