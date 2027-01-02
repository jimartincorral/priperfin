import { describe, expect, it } from 'vitest';
import { rowPieces, rowWindow, ROWS_DRAWN_WHOLE } from './row-window';

const at = (scrollTop: number, more = {}) =>
  rowWindow({ total: 1500, rowHeight: 44, scrollTop, height: 880, ...more });
const rowsOf = (pieces: ReturnType<typeof rowPieces>) => pieces.flatMap((p) => ('row' in p ? [p.row] : []));
const heightOf = (pieces: ReturnType<typeof rowPieces>) =>
  pieces.reduce((sum, p) => sum + ('row' in p ? 1 : p.gap), 0);

describe('rowWindow', () => {
  it('draws a short list whole', () => {
    expect(at(0, { total: ROWS_DRAWN_WHOLE })).toEqual({ from: 0, to: ROWS_DRAWN_WHOLE });
  });

  it('draws what is on screen and some around it', () => {
    expect(at(0)).toEqual({ from: 0, to: 50 });
    // Rows 500 to 520 are on screen
    expect(at(22_000)).toEqual({ from: 470, to: 550 });
  });

  it('keeps the same rows while only a few scroll by', () => {
    expect(at(22_000 + 5 * 44)).toEqual(expect.objectContaining({ from: 470 }));
  });

  it('always has the rows on screen, wherever it is scrolled', () => {
    for (let scrollTop = 0; scrollTop <= 1500 * 44 - 880; scrollTop += 333) {
      const { from, to } = at(scrollTop);
      expect(from).toBeLessThanOrEqual(Math.floor(scrollTop / 44));
      expect(to).toBeGreaterThanOrEqual(Math.min(1500, Math.ceil((scrollTop + 880) / 44)));
    }
  });

  it('takes the height of the open row into account', () => {
    const open = { row: 10, extra: 600 };
    // 600 further down shows the same rows as without the open one
    expect(at(22_000 + 600, { open })).toEqual(at(22_000));
    // Not for what is above it
    expect(at(22_000, { open: { row: 900, extra: 600 } })).toEqual(at(22_000));
    // Within the open row itself
    expect(at(11 * 44 + 300, { open }).from).toBe(0);
  });

  it('draws the end of a list that became shorter', () => {
    const { from, to } = at(60_000, { total: 300 });
    expect(to).toBe(300);
    expect(from).toBeLessThanOrEqual(300 - 20);
  });
});

describe('rowPieces', () => {
  it('fills what is not drawn with gaps of the same height', () => {
    const pieces = rowPieces(1500, { from: 470, to: 550 });
    expect(pieces[0]).toEqual({ gap: 470, before: 470 });
    expect(pieces.at(-1)).toEqual({ gap: 950, before: 1500 });
    expect(rowsOf(pieces)).toHaveLength(80);
    expect(heightOf(pieces)).toBe(1500);
  });

  it('keeps the rows that have to stay, where they belong', () => {
    const pieces = rowPieces(1500, { from: 470, to: 550 }, [3, 1499, 500, 3, -1]);
    const rows = rowsOf(pieces);
    expect(rows[0]).toBe(3);
    expect(rows.at(-1)).toBe(1499);
    expect(rows).toHaveLength(82);
    expect(heightOf(pieces)).toBe(1500);
  });

  it('has no gaps when everything is drawn', () => {
    expect(rowPieces(5, { from: 0, to: 5 })).toEqual([0, 1, 2, 3, 4].map((row) => ({ row })));
    expect(rowPieces(0, { from: 0, to: 0 })).toEqual([]);
  });
});
