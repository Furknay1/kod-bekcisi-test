export interface AddedLine {
  /** Line number in the new version of the file. */
  line: number;
  text: string;
  /** Lines added next to each other share a run number. */
  run: number;
}

const HUNK_HEADER = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/** Lines a unified diff adds, with their line numbers in the new file. */
export function addedLines(patch: string | undefined): AddedLine[] {
  if (!patch) return [];
  const out: AddedLine[] = [];
  let next = 0;
  let run = -1;
  let inRun = false;

  for (const raw of patch.split('\n')) {
    const text = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    const hunk = HUNK_HEADER.exec(text);
    if (hunk) {
      next = Number(hunk[1]);
      inRun = false;
    } else if (text.startsWith('+')) {
      if (!inRun) {
        run++;
        inRun = true;
      }
      out.push({ line: next, text: text.slice(1), run });
      next++;
    } else if (text.startsWith('-') || text.startsWith('\\')) {
      // Removed lines and "\ No newline at end of file" do not exist in the new file.
    } else {
      next++;
      inRun = false;
    }
  }
  return out;
}
