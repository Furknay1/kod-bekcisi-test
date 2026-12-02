import { describe, expect, it } from 'vitest';
import { defaultConfig } from '../src/config';
import { assessRisk, parseFailOn, reaches } from '../src/score';
import type { Signal } from '../src/types';

const size = (points: number): Signal => ({ id: 'size', points, lines: 0, files: 0 });

describe('assessRisk', () => {
  it('applies weights, drops zero-point signals, sorts and caps at 100', () => {
    const config = defaultConfig();
    config.weights.secrets = 2;
    config.weights.duplication = 0;
    const result = assessRisk(
      [
        size(10),
        { id: 'secrets', points: 60, hits: [{ file: 'a', line: 1, kind: 'private-key' }] },
        { id: 'duplication', points: 15, blocks: [] },
        { id: 'tests', points: 0, codeFiles: [], codeLines: 0, testsTouched: true, deletedTests: [] },
      ],
      config,
    );
    expect(result.score).toBe(100);
    expect(result.level).toBe('high');
    expect(result.signals.map((s) => [s.signal.id, s.points])).toEqual([
      ['secrets', 120],
      ['size', 10],
    ]);
  });

  it.each([
    [0, 'low'],
    [29, 'low'],
    [30, 'medium'],
    [59, 'medium'],
    [60, 'high'],
  ])('a score of %i is %s by default', (score, level) => {
    expect(assessRisk([size(score)], defaultConfig()).level).toBe(level);
  });

  it('raises the score for AI-written pull requests', () => {
    const config = defaultConfig();
    expect(assessRisk([size(40)], config, 'yes')).toMatchObject({ score: 50, level: 'medium', multiplier: 1.25 });
    expect(assessRisk([size(40)], config, 'likely')).toMatchObject({ score: 44, multiplier: 1.1 });
    expect(assessRisk([size(40)], config, 'no')).toMatchObject({ score: 40, multiplier: 1 });
    expect(assessRisk([size(90)], config, 'yes').score).toBe(100);
  });

  it('uses thresholds from the settings', () => {
    const config = defaultConfig();
    config.thresholds = { medium: 10, high: 20 };
    expect(assessRisk([size(20)], config).level).toBe('high');
  });
});

describe('fail-on', () => {
  it.each([
    ['', null],
    ['none', null],
    ['HIGH', 'high'],
    [' medium ', 'medium'],
    ['low', undefined],
    ['always', undefined],
  ])('parses %j', (input, expected) => {
    expect(parseFailOn(input)).toBe(expected);
  });

  it('compares levels', () => {
    expect(reaches('high', 'medium')).toBe(true);
    expect(reaches('medium', 'medium')).toBe(true);
    expect(reaches('medium', 'high')).toBe(false);
  });
});
