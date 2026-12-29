import type { FoundTransaction, SearchResult, YearFound } from '../api/client';
import { i18n } from '../i18n/i18n';
import { categoryText, formatDay, money } from './recurring';

/** How a search over all years reads. */

const t = (key: string, params?: Record<string, string | number>) => i18n.t(`search.${key}`, params);

/** Mostly paid, or mostly received: which way its figures count as positive. */
export const isIncome = (r: Pick<SearchResult, 'paid' | 'received'>) => r.received > r.paid;

const cents = (value: number) => Math.round(value * 100) / 100;

/** What a year comes to, less what went the other way. */
export const netOf = (y: Pick<YearFound, 'paid' | 'received'>, income: boolean) =>
  cents(income ? y.received - y.paid : y.paid - y.received);

/** With a minus only when there is one. */
export const net = (value: number) => `${value < 0 ? '−' : ''}${money(value)}`;

/**
 * The main figure and what it is. Null when only transfers were found. What
 * came in is less spent for one shop; without words, the two have nothing to
 * do with each other.
 */
export function headline(r: SearchResult, words = true): { amount: string; label: string } | null {
  if (!r.paid && !r.received) return null;
  if (!words && r.paid && r.received) return { amount: money(r.paid), label: t('paid_and', { received: money(r.received) }) };
  const income = isIncome(r);
  const back = income ? r.paid : r.received;
  return {
    amount: net(netOf(r, income)),
    label: t(`${income ? 'received' : 'paid'}${back ? '_net' : ''}`, { back: money(back) }),
  };
}

/** "12 transactions, from 3 Mar 2022 to 10 Dec". */
export function countText(r: SearchResult, today: string): string {
  const { count, first, last } = r;
  if (!first || !last) return '';
  if (count === 1) return t('count_one', { date: formatDay(last, today) });
  if (first === last) return t('count_day', { count, date: formatDay(last, today) });
  // Both with their year when only one would have it
  const seenFrom = first.slice(0, 4) === last.slice(0, 4) ? today : '1900-01-01';
  return t('count', { count, from: formatDay(first, seenFrom), to: formatDay(last, seenFrom) });
}

/** What the figures leave out or include that is easy to miss. */
export function notes(r: SearchResult): string[] {
  const { notSpending, transfers } = r;
  return [
    ...(notSpending > 0 ? [t('not_spending', { amount: money(notSpending) })] : []),
    ...(transfers > 0 ? [t(transfers === 1 ? 'transfers_one' : 'transfers', { count: transfers })] : []),
  ];
}

/** Under a transaction: when, what for and from where. */
export function detailText(f: FoundTransaction, today: string): string {
  const category = f.category
    ? categoryText(f.category)
    : f.split ? t('split') : f.kind ? null : i18n.t('common.uncategorized');
  return [
    formatDay(f.day, today),
    f.pending ? i18n.t('bank_sync.pending') : null,
    f.exceptional ? i18n.t('exceptional.mark') : null,
    f.kind ? t(`kind_${f.kind}`) : null,
    category,
    f.accountName,
  ].filter(Boolean).join(' · ');
}

/** With its sign, as only the part that was looked for when it is split. */
export const amountText = (amount: number) => `${amount < 0 ? '−' : '+'}${money(amount)}`;

/** That transaction on the Expenses screen, open and in its month. */
export function transactionLink(f: Pick<FoundTransaction, 'id' | 'day'>): string {
  const [year, month] = f.day.split('-').map(Number);
  return `./?${new URLSearchParams({ mode: 'month', month: `${month}`, year: `${year}`, tx: f.id })}`;
}

export const searchLink = (q: string) => (q.trim() ? `search?${new URLSearchParams({ q: q.trim() })}` : 'search');
