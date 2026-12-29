import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { i18n } from '../i18n/i18n';
import { leftOutText, markOf, markText, spentNote, withMark } from './exceptional';

const split = (amount: string, exceptional = false) => ({ amount, exceptional });

beforeEach(() => {
  i18n.setLocale('en');
  localStorage.setItem('priperfin_currency', 'EUR');
});
afterEach(() => localStorage.removeItem('priperfin_currency'));

describe('the mark of a payment', () => {
  it('is its own while it is whole, and that of its parts once divided', () => {
    expect(markOf({ amount: '-900.00', exceptional: true })).toEqual({ state: 'all', amount: 900 });
    expect(markOf({ amount: '-900.00', splits: [] })).toEqual({ state: 'none', amount: 0 });
    const parts = { amount: '-100', splits: [split('-80.10', true), split('-19.90')] };
    expect(markOf(parts)).toEqual({ state: 'some', amount: 80.1 });
    expect(markOf({ ...parts, splits: parts.splits.map((s) => ({ ...s, exceptional: true })) })).toEqual({ state: 'all', amount: 100 });
  });

  it('goes to all of it, and is taken off all of it', () => {
    const parts = { id: 'a', amount: '-100', splits: [split('-80', true), split('-20')] };
    const marked = withMark(parts, true);
    expect(markOf(marked).state).toBe('all');
    // As the server has it: only the parts say it
    expect(marked).not.toHaveProperty('exceptional');
    expect(markOf(withMark(marked, false)).state).toBe('none');
    expect(withMark({ amount: '-5' }, true)).toEqual({ amount: '-5', exceptional: true });
  });

  it('reads as such, with how much when it is only a part', () => {
    expect(markText({ amount: '-9' })).toBeNull();
    expect(markText({ amount: '-9', exceptional: true })).toBe('Exceptional');
    expect(markText({ amount: '-100', splits: [split('-80', true), split('-20')] })).toBe('€80.00 exceptional');
  });
});

describe('what is said about it', () => {
  it('is a note on a budget only when there is any', () => {
    expect(spentNote({ exceptional: 900 })).toBe('€900.00 of it exceptional');
    expect(spentNote({ exceptional: 0 })).toBeNull();
    expect(spentNote({ exceptional: -50 })).toBeNull();
    expect(spentNote({})).toBeNull();
  });

  it('is what an average leaves out, paid and received apart', () => {
    expect(leftOutText({})).toBeNull();
    expect(leftOutText({ out: 900 })).toBe('Without €900.00 of exceptional payments.');
    expect(leftOutText({ in: 5000 }, (n) => `${n}`)).toBe('Without 5000 of exceptional income.');
    expect(leftOutText({ out: 900, in: 5000 })).toBe('Without €900.00 of exceptional payments and €5,000.00 of exceptional income.');
  });

  it('is there in Spanish', () => {
    i18n.setLocale('es');
    for (const text of [leftOutText({ out: 1 }), leftOutText({ in: 1 }), leftOutText({ out: 1, in: 1 }), spentNote({ exceptional: 1 }), markText({ amount: 1, exceptional: true })]) {
      expect(text).toMatch(/xcepcional/);
      expect(text).not.toMatch(/[{}]|exceptional\./);
    }
  });
});
