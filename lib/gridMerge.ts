/**
 * Stitch the grids of a chunked extraction back into one table.
 *
 * Pure, and shared by the browser (preview, Excel download) and the server
 * (/api/gsheet), so the Google Sheet holds exactly the rows the visitor saw.
 */

export type Grid = (string | null)[][];

/** Rows are identical across chunk boundaries only for the repeated header. */
export function sameRow(a: (string | null)[] | undefined, b: (string | null)[] | undefined): boolean {
  if (!a || !b || a.length !== b.length) return false;
  return a.every((cell, i) => (cell ?? "") === (b[i] ?? ""));
}

/** First grid whole; later grids drop a first row that repeats the first grid's header. */
export function mergeGrids(grids: Grid[]): Grid {
  const merged: Grid = [];
  let header: (string | null)[] | undefined;
  for (const rows of grids) {
    if (rows.length === 0) continue;
    if (!header) {
      header = rows[0];
      merged.push(...rows);
    } else {
      merged.push(...(sameRow(rows[0], header) ? rows.slice(1) : rows));
    }
  }
  return merged;
}
