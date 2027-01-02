/**
 * Which rows of a long list to draw: those on screen and some around them. What is left out keeps its
 * height, so the scroll bar and every row stay where they would be.
 */

/** Shorter lists are drawn whole, which keeps the browser's own page search working in them. */
export const ROWS_DRAWN_WHOLE = 200;
/** Rows drawn above and below the screen, so that scrolling meets rows and not a gap. */
const AROUND = 30;
/** The rows drawn change in steps of this many, not with each row that scrolls by. */
const STEP = 10;

export interface RowWindow {
  /** First row to draw. */
  from: number;
  /** The one after the last. */
  to: number;
}

export type RowPiece = { row: number } | { gap: number; before: number };

/** What of the list is on screen; `open` is a row that is taller than the others, by `extra`. */
export function rowWindow(at: {
  total: number;
  rowHeight: number;
  scrollTop: number;
  height: number;
  open?: { row: number; extra: number } | null;
}): RowWindow {
  const { total, rowHeight, open } = at;
  if (total <= ROWS_DRAWN_WHOLE || rowHeight <= 0) return { from: 0, to: total };

  const rowAt = (y: number) => {
    if (!open || y < (open.row + 1) * rowHeight) return Math.floor(y / rowHeight);
    return Math.max(open.row, Math.floor((y - open.extra) / rowHeight));
  };
  const shown = Math.ceil(at.height / rowHeight);
  // A list that became shorter is drawn to its end until the browser has scrolled back
  const top = Math.min(rowAt(Math.max(0, at.scrollTop)), Math.max(0, total - shown));
  const bottom = Math.max(rowAt(Math.max(0, at.scrollTop) + at.height), top + shown);
  return {
    from: Math.max(0, Math.floor((top - AROUND) / STEP) * STEP),
    to: Math.min(total, Math.ceil((bottom + AROUND) / STEP) * STEP),
  };
}

/** The rows to draw, in order, with the gaps between them; `also` are rows that stay wherever they are. */
export function rowPieces(total: number, window: RowWindow, also: number[] = []): RowPiece[] {
  const inWindow = (row: number) => row >= window.from && row < window.to;
  const apart = [...new Set(also)].filter((row) => row >= 0 && row < total && !inWindow(row)).sort((a, b) => a - b);
  const rows = [
    ...apart.filter((row) => row < window.from),
    ...Array.from({ length: Math.max(0, window.to - window.from) }, (_, i) => window.from + i),
    ...apart.filter((row) => row >= window.to),
  ];

  const pieces: RowPiece[] = [];
  let next = 0;
  for (const row of rows) {
    if (row > next) pieces.push({ gap: row - next, before: row });
    pieces.push({ row });
    next = row + 1;
  }
  if (next < total) pieces.push({ gap: total - next, before: total });
  return pieces;
}
