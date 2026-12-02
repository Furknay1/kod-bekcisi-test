import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseDocument } from 'yaml';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

describe('action.yml', () => {
  const doc = parseDocument(read('action.yml'));
  const manifest = doc.toJS() as { inputs: Record<string, { default?: string }>; outputs: Record<string, unknown> };

  it('is valid YAML', () => {
    expect(doc.errors.map((e) => e.message)).toEqual([]);
  });

  it('declares every input and output the code uses', () => {
    const index = read('src/index.ts');
    const inputs = [...index.matchAll(/getInput\('([^']+)'/g)].map((m) => m[1]);
    const outputs = [...index.matchAll(/setOutput\('([^']+)'/g)].map((m) => m[1]);
    expect(Object.keys(manifest.inputs).sort()).toEqual([...new Set(inputs)].sort());
    expect(Object.keys(manifest.outputs).sort()).toEqual([...new Set(outputs)].sort());
  });

  it('defaults to warning only', () => {
    expect(manifest.inputs['fail-on']?.default).toBe('none');
  });
});
