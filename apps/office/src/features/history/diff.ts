/** A line of a unified patch with its numbers in the old and the new file. */
export interface DiffLine {
  kind: "hunk" | "add" | "del" | "same" | "note";
  old: number | null;
  new: number | null;
  text: string;
}

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/** GitHub's patch of one file (only hunks, no file header) as numbered lines. */
export function parsePatch(patch: string): DiffLine[] {
  let old = 0;
  let next = 0;
  return patch.split("\n").map((line): DiffLine => {
    const hunk = HUNK.exec(line);
    if (hunk) {
      old = Number(hunk[1]);
      next = Number(hunk[2]);
      return { kind: "hunk", old: null, new: null, text: line };
    }
    if (line.startsWith("\\")) return { kind: "note", old: null, new: null, text: line };
    if (line.startsWith("+")) return { kind: "add", old: null, new: next++, text: line.slice(1) };
    if (line.startsWith("-")) return { kind: "del", old: old++, new: null, text: line.slice(1) };
    return { kind: "same", old: old++, new: next++, text: line.slice(1) };
  });
}
