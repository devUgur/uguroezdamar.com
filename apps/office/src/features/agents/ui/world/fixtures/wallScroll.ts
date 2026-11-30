/** Rows of the project wall that fit at once. */
export const VISIBLE_ROWS = 4;
/** Seconds per row, and how many of them it moves: in between one can read. */
const HOLD = 3.2;
const GLIDE = 0.9;

/**
 * By how many rows the list has moved on. A list that fits stands still; a longer one goes on row by row and begins
 * again after its last. A chosen project keeps it at that project's row.
 */
export function wallScroll(seconds: number, rows: number, chosenRow: number | null): number {
  if (rows <= VISIBLE_ROWS) return 0;
  if (chosenRow !== null) return chosenRow;
  const row = Math.floor(seconds / HOLD);
  const part = Math.min(1, Math.max(0, (seconds - row * HOLD - (HOLD - GLIDE)) / GLIDE));
  return (row + part * part * (3 - 2 * part)) % rows;
}
