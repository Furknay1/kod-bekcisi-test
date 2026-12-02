import { collectPullRequest } from './collect';
import { upsertComment } from './comment';
import { parseLanguage } from './i18n';
import { renderComment } from './render';
import type { GitHubClient, PullRequestPayload } from './types';

export const SUPPORTED_EVENTS = ['pull_request', 'pull_request_target'] as const;

export interface Logger {
  info(message: string): void;
  warning(message: string): void;
}

export interface RunOptions {
  eventName: string;
  payload: { pull_request?: unknown };
  language: string;
  client: GitHubClient;
  logger: Logger;
}

export type RunResult =
  | { status: 'skipped'; reason: string }
  | { status: 'commented'; commentId: number; created: boolean; body: string }
  | { status: 'comment-failed'; body: string; reason: string };

function httpStatus(error: unknown): number | undefined {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : undefined;
}

export async function run({ eventName, payload, language, client, logger }: RunOptions): Promise<RunResult> {
  if (!(SUPPORTED_EVENTS as readonly string[]).includes(eventName) || !payload.pull_request) {
    const reason = `Event "${eventName}" is not a pull request event; nothing to review.`;
    logger.info(reason);
    return { status: 'skipped', reason };
  }

  let lang = parseLanguage(language);
  if (!lang) {
    logger.warning(`Unknown language "${language}"; falling back to English. Supported: en, tr.`);
    lang = 'en';
  }

  const pr = await collectPullRequest(client, payload.pull_request as PullRequestPayload);
  logger.info(
    `PR #${pr.number}: ${pr.totals.files} files, +${pr.totals.additions}/-${pr.totals.deletions}, ${pr.totals.commits} commits`,
  );
  const body = renderComment(pr, lang);

  try {
    const { id, created } = await upsertComment(client, pr.number, body);
    logger.info(`${created ? 'Created' : 'Updated'} comment ${id}.`);
    return { status: 'commented', commentId: id, created, body };
  } catch (error) {
    const status = httpStatus(error);
    // Fork PRs on `pull_request` get a read-only token: report in the job summary instead of failing.
    if (status === 403 || status === 404) {
      const reason =
        `Could not write the pull request comment (HTTP ${status}). The token is probably read-only, ` +
        'which is normal for pull requests from forks. The result is in the job summary instead.';
      logger.warning(reason);
      return { status: 'comment-failed', body, reason };
    }
    throw error;
  }
}
