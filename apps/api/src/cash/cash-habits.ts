/** What someone usually spends cash on. Pure functions. */
import { fromCents, toCents, type Day } from '../monthly-balances/ledger';
import { dayOf } from '../investments/payments';

export interface CashEntry {
  day: Day;
  /** Above zero: paid. */
  amount: number;
  description: string;
  categoryId: string | null;
  /** What it explains, when a withdrawal was divided. */
  lot: string | null;
  /** When it was entered. */
  at: number;
  /** When it was divided over several categories. */
  splits: { amount: number; categoryId: string | null }[];
}

export type Habit = Pick<CashEntry, 'amount' | 'description' | 'categoryId'>;

/** How many usual payments are offered. */
const OFFERED = 5;
const RECENT_DAYS = 183;

const habitOf = ({ amount, description, categoryId }: CashEntry): Habit => ({
  amount,
  description,
  categoryId,
});

export function habits(entries: CashEntry[], now: Date) {
  const newest = [...entries].sort((a, b) => b.at - a.at);

  // The withdrawal that was divided last, in the order it was entered.
  const lot = newest.find((e) => e.lot)?.lot;
  const lastTime = lot
    ? newest
        .filter((e) => e.lot === lot)
        .reverse()
        .map(habitOf)
    : [];

  const since = dayOf(new Date(now.getTime() - RECENT_DAYS * 86_400_000));
  const usual = new Map<string, { times: number; last: CashEntry }>();
  for (const e of newest) {
    if (e.lot || e.day < since) continue;
    const key = `${e.categoryId}|${e.description.toLowerCase()}`;
    const known = usual.get(key);
    if (known) known.times++;
    else usual.set(key, { times: 1, last: e });
  }
  const often = [...usual.values()]
    .sort((a, b) => b.times - a.times || b.last.at - a.last.at)
    .slice(0, OFFERED)
    .map(({ last }) => habitOf(last));

  return { lastTime, often };
}

/** What cash went on from a day on, the largest first; what nobody explained
 * apart. */
export function whereItWent(
  entries: CashEntry[],
  unexplained: { day: Day; amount: number }[],
  since: Day,
) {
  const by = new Map<string | null, number>();
  for (const e of entries) {
    if (e.day < since) continue;
    for (const { amount, categoryId } of e.splits.length ? e.splits : [e]) {
      by.set(categoryId, (by.get(categoryId) ?? 0) + toCents(amount));
    }
  }
  return {
    categories: [...by]
      .map(([categoryId, cents]) => ({ categoryId, amount: fromCents(cents) }))
      .sort((a, b) => b.amount - a.amount),
    unexplained: fromCents(
      unexplained
        .filter((u) => u.day >= since)
        .reduce((sum, u) => sum + toCents(u.amount), 0),
    ),
  };
}
