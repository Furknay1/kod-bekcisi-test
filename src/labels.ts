import { httpStatus } from './github';
import type { GitHubClient, Language, Logger, RiskLevel } from './types';

export const RISK_LABELS: Record<Language, Record<RiskLevel, string>> = {
  en: { low: 'risk: low', medium: 'risk: medium', high: 'risk: high' },
  tr: { low: 'risk: düşük', medium: 'risk: orta', high: 'risk: yüksek' },
};

const COLORS: Record<RiskLevel, string> = { low: '2da44e', medium: 'd4a72c', high: 'cf222e' };
const DESCRIPTION = 'Review risk set by Kod Bekçisi';

const OUR_LABELS = new Set(Object.values(RISK_LABELS).flatMap((byLevel) => Object.values(byLevel)));

/**
 * Leaves exactly one risk label on the PR. Labels are a convenience, so any failure is a warning.
 * Returns whether the label is in place.
 */
export async function applyRiskLabel(
  client: GitHubClient,
  issueNumber: number,
  current: string[],
  level: RiskLevel,
  lang: Language,
  logger: Logger,
): Promise<boolean> {
  const wanted = RISK_LABELS[lang][level];
  try {
    for (const name of current) {
      if (OUR_LABELS.has(name) && name !== wanted) {
        await client.removeLabel(issueNumber, name).catch((error: unknown) => {
          if (httpStatus(error) !== 404) throw error; // already gone
        });
      }
    }
    if (!current.includes(wanted)) {
      // Create it first so it gets our colour; 422 means it already exists, 403 means we may only attach it.
      await client.createLabel(wanted, COLORS[level], DESCRIPTION).catch((error: unknown) => {
        const status = httpStatus(error);
        if (status !== 422 && status !== 403) throw error;
      });
      await client.addLabels(issueNumber, [wanted]);
    }
    return true;
  } catch (error) {
    const status = httpStatus(error);
    const reason = error instanceof Error ? error.message : String(error);
    logger.warning(
      `Could not set the "${wanted}" label (${status ? `HTTP ${status}: ` : ''}${reason}). ` +
        'The token may be read-only (forks) or lack the "pull-requests: write" permission.',
    );
    return false;
  }
}
