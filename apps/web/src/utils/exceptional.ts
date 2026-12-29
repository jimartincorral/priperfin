import { html, nothing } from 'lit';
import { i18n } from '../i18n/i18n';
import { money } from './recurring';

/**
 * Payments the user marked as exceptional: they count in their month, and are
 * left out of what a usual month is. A payment that is divided has the mark on
 * its parts.
 */

const t = (key: string, params?: Record<string, string | number>) => i18n.t(`exceptional.${key}`, params);

const cents = (value: number | string) => Math.round(Number(value) * 100);

interface Line {
  /** Text, as the server sends amounts. */
  amount: number | string;
  exceptional?: boolean;
}

export interface Markable extends Line {
  splits?: Line[] | null;
}

/** How much of it is marked: all, only some parts, or nothing. Without a sign. */
export function markOf(tx: Markable): { state: 'all' | 'some' | 'none'; amount: number } {
  const lines: Line[] = tx.splits?.length ? tx.splits : [tx];
  const marked = lines.filter((l) => l.exceptional);
  return {
    state: !marked.length ? 'none' : marked.length === lines.length ? 'all' : 'some',
    amount: Math.abs(marked.reduce((sum, l) => sum + cents(l.amount), 0)) / 100,
  };
}

/** The payment with all of it marked or not, as the server then has it. */
export function withMark<T extends Markable>(tx: T, exceptional: boolean): T {
  return tx.splits?.length
    ? { ...tx, splits: tx.splits.map((s) => ({ ...s, exceptional })) }
    : { ...tx, exceptional };
}

/** On a payment's row. */
export function markText(tx: Markable): string | null {
  const { state, amount } = markOf(tx);
  return state === 'none' ? null : state === 'all' ? t('mark') : t('part', { amount: money(amount) });
}

/** Added to what a budget was used for: "€900.00 of it exceptional". */
export const spentNote = (item: { exceptional?: number }, format: (value: number) => string = money): string | null =>
  item.exceptional && item.exceptional > 0 ? t('of_spent', { amount: format(item.exceptional) }) : null;

/** What an average leaves out; null when that is nothing. */
export function leftOutText({ out = 0, in: received = 0 }: { out?: number; in?: number }, format: (value: number) => string = money): string | null {
  if (out > 0 && received > 0) return t('left_out_both', { out: format(out), in: format(received) });
  if (received > 0) return t('left_out_in', { amount: format(received) });
  return out > 0 ? t('left_out', { amount: format(out) }) : null;
}

/** All of them, from every year. */
export const exceptionalLink = 'search?exceptional=1';

/** What is left out, with a way to see which payments those are. */
export function leftOutNote(text: string | null, cls = 'muted') {
  return text ? html`<p class="${cls}">${text} <a href="${exceptionalLink}">${t('show')}</a></p>` : nothing;
}
