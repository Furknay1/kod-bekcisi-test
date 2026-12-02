import { describe, expect, it } from 'vitest';
import { addedLines } from '../src/diff';

describe('addedLines', () => {
  it('numbers added lines across hunks and groups neighbours into runs', () => {
    const patch = [
      '@@ -1,3 +1,4 @@',
      ' a',
      '-b',
      '+B',
      '+C',
      ' d',
      '@@ -10,2 +11,3 @@',
      ' x',
      '+y',
      '\\ No newline at end of file',
    ].join('\n');
    expect(addedLines(patch)).toEqual([
      { line: 2, text: 'B', run: 0 },
      { line: 3, text: 'C', run: 0 },
      { line: 12, text: 'y', run: 1 },
    ]);
  });

  it('handles CRLF patches and missing patches', () => {
    expect(addedLines('@@ -0,0 +1,2 @@\r\n+a\r\n+b')).toEqual([
      { line: 1, text: 'a', run: 0 },
      { line: 2, text: 'b', run: 0 },
    ]);
    expect(addedLines(undefined)).toEqual([]);
  });
});
