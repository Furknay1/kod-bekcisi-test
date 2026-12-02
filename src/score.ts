import type { Config } from './config';
import type { RiskLevel, Signal } from './types';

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
}

const RANK: Record<RiskLevel, number> = { low: 0, medium: 1, high: 2 };

export function assessRisk(signals: Signal[], config: Config): RiskAssessment {
  const scored = signals
    .map((signal) => ({ signal, points: Math.round(signal.points * config.weights[signal.id]) }))
    .filter((s) => s.points > 0)
    .sort((a, b) => b.points - a.points);
  const score = Math.min(100, scored.reduce((n, s) => n + s.points, 0));
  const { medium, high } = config.thresholds;
  const level: RiskLevel = score >= high ? 'high' : score >= medium ? 'medium' : 'low';
  return { score, level, signals: scored };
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
