import { addMonths, monthOf, type Month } from '../budgets/budget-engine';

/**
 * Payments that look exceptional: far larger than what is usual, to someone
 * who is hardly ever paid, and not something that comes back each year. Pure
 * functions, and without word lists: only amounts, days and who it was with
 * count.
 */

export interface ExceptionalEntry {
  id: string;
  date: Date;
  /** Signed: negative is money going out. */
  amount: number;
  /** Who it was with, the same for all payments to them. */
  payee: string;
  categoryId: string | null;
  /** What kind of category; null without one. */
  type: string | null;
  /** The user said so already, of all or a part of it. */
  exceptional: boolean;
  /** Booked elsewhere or expected: a loan's, a bill's, cash, or divided. It
   * says what is usual, and is never suggested itself. */
  settled: boolean;
}

export interface ExceptionalSuggestion {
  kind: 'exceptional';
  transaction: { id: string; date: string; amount: number };
  /** What it adds to the average month of a year. */
  monthly: number;
  /** What usually is spent (or comes in) in a month. */
  usual: number;
  /** Too little is recorded to know whether it came a year before as well. */
  unsure: boolean;
}

/** Fewer say nothing about what is usual. */
const LEAST_MONTHS = 6;
const YEAR = 12;
/** That part of a usual month, and more when it could be a yearly one. */
const LARGE = 0.25;
const LARGE_UNSURE = 0.5;
/** Someone paid in more months than this is not an exception. */
const SELDOM = 2;
/** One other alike in its category can be chance, two are a habit. */
const ALIKE = 1;
const MAX = 5;
const DAY = 24 * 60 * 60 * 1000;

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Which way it counts: refunds are neither. */
const wayOf = (e: ExceptionalEntry): 'out' | 'in' | null =>
  e.type === 'GOAL'
    ? null
    : e.amount < 0
      ? e.type === 'INCOME'
        ? null
        : 'out'
      : e.type === 'EXPENSE'
        ? null
        : 'in';

export function suggestExceptional(
  entries: ExceptionalEntry[],
  /** The month under way. */
  current: Month,
  /** The first complete month there are transactions for. */
  dataFrom: Month,
  no: (id: string) => boolean,
): ExceptionalSuggestion[] {
  const oldest = addMonths(current, -YEAR);
  const from = dataFrom > oldest ? dataFrom : oldest;
  const complete: Month[] = [];
  for (let m = from; m < current; m = addMonths(m, 1)) complete.push(m);
  if (complete.length < LEAST_MONTHS) return [];

  const found: ExceptionalSuggestion[] = [];
  for (const way of ['out', 'in'] as const) {
    const rows = entries.filter((e) => wayOf(e) === way);
    const perMonth = new Map(complete.map((m) => [m, 0]));
    const monthsOf = new Map<string, Set<Month>>();
    for (const e of rows) {
      const month = monthOf(e.date);
      const total = perMonth.get(month);
      if (total !== undefined && !e.exceptional) {
        perMonth.set(month, total + Math.abs(e.amount));
      }
      const months = monthsOf.get(e.payee) ?? new Set();
      monthsOf.set(e.payee, months.add(month));
    }
    const usual = median([...perMonth.values()]);
    if (!usual) continue;
    const regular = (e: ExceptionalEntry) =>
      e.settled || (e.payee && monthsOf.get(e.payee)!.size > SELDOM);

    for (const e of rows) {
      if (e.exceptional || regular(e) || no(e.id)) continue;
      const month = monthOf(e.date);
      if (month < from) continue;
      const amount = Math.abs(e.amount);
      if (amount < usual * LARGE) continue;
      const unsure = addMonths(month, -YEAR) < dataFrom;
      if (unsure && amount < usual * LARGE_UNSURE) continue;

      const alike = rows.filter((o) => {
        if (o.id === e.id || Math.abs(o.amount) < amount / 2) return false;
        const same = !!e.payee && o.payee === e.payee;
        return (
          same ||
          (!!e.categoryId && o.categoryId === e.categoryId && !regular(o))
        );
      });
      if (alike.length > ALIKE) continue;
      // A year before or after, give or take: it comes back
      const yearly = alike.some((o) => {
        const days = Math.abs(o.date.getTime() - e.date.getTime()) / DAY;
        return days > 300 && days < 430;
      });
      if (yearly) continue;
      found.push({
        kind: 'exceptional',
        transaction: {
          id: e.id,
          date: e.date.toISOString().slice(0, 10),
          amount: e.amount,
        },
        monthly: round2(amount / YEAR),
        usual: round2(usual),
        unsure,
      });
    }
  }
  return found
    .sort(
      (a, b) => Math.abs(b.transaction.amount) - Math.abs(a.transaction.amount),
    )
    .slice(0, MAX);
}
