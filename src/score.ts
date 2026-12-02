import type { Config } from './config';
import type { AiVerdict, RiskLevel, Signal } from './types';

export interface ScoredSignal {
  signal: Signal;
  /** Points after the config weight. */
  points: number;
}

export interface RiskAssessment {
  score: number;
  level: RiskLevel;
  /** Signals that added points, highest first. */
  signals: ScoredSignal[];
  /** Applied to the sum of the signals because of AI authorship; 1 when none. */
  multiplier: number;
}

const RANK: Record<RiskLevel, number> = { low: 0, medium: 1, high: 2 };

export function assessRisk(signals: Signal[], config: Config, ai: AiVerdict = 'no'): RiskAssessment {
  const scored = signals
    .map((signal) => ({ signal, points: Math.round(signal.points * config.weights[signal.id]) }))
    .filter((s) => s.points > 0)
    .sort((a, b) => b.points - a.points);
  const multiplier = ai === 'no' ? 1 : config.aiMultiplier[ai];
  const sum = scored.reduce((n, s) => n + s.points, 0);
  const score = Math.min(100, Math.round(sum * multiplier));
  const { medium, high } = config.thresholds;
  const level: RiskLevel = score >= high ? 'high' : score >= medium ? 'medium' : 'low';
  return { score, level, signals: scored, multiplier };
}

/** Reads the `fail-on` input: none, medium or high. Returns undefined for anything else. */
export function parseFailOn(value: string): Exclude<RiskLevel, 'low'> | null | undefined {
  const v = value.trim().toLowerCase();
  if (v === '' || v === 'none') return null;
  if (v === 'medium' || v === 'high') return v;
  return undefined;
}

export function reaches(level: RiskLevel, threshold: RiskLevel): boolean {
  return RANK[level] >= RANK[threshold];
}
