/** What someone was paid, or paid, over the years. Pure functions. */
import { fromCents, toCents, type Day } from '../monthly-balances/ledger';
import { median } from '../recurring/recurring-engine';

export interface PaymentLine {
  day: Day;
  amount: number;
  /** Did not count as spending: paid off a loan, or went into an investment. */
  notSpending: number;
  parts: { amount: number; categoryId: string | null }[];
}

export interface PayeeFigures {
  count: number;
  /** Which way most of the money went. */
  way: 'out' | 'in';
  paid: number;
  received: number;
  /** Of `paid`, what the reports leave out. */
  notSpending: number;
  first: Day | null;
  last: Day | null;
  /** The latest first, with the empty ones in between. */
  years: { year: number; count: number; paid: number; received: number }[];
  /** The last two years, the oldest first. Net, in the way it mostly went. */
  months: { month: string; amount: number }[];
  /** Of the last twelve months that had any. */
  usual: {
    /** The one in the middle, of those that went the usual way. */
    amount: number;
    /** All of them were (nearly) the same. */
    steady: boolean;
    count: number;
    /** Over how many months, fewer than twelve for someone new. */
    months: number;
  } | null;
  /** What it was for, the most first; the same way as the most went. */
  categories: { categoryId: string | null; amount: number }[];
}

const MONTHS = 24;
const YEAR = 12;

const monthNumber = (day: Day) =>
  Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;
const monthName = (n: number) =>
  `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`;

export function payeeFigures(lines: PaymentLine[], today: Day): PayeeFigures {
  const years = new Map<number, PayeeFigures['years'][number]>();
  let paid = 0;
  let received = 0;
  let notSpending = 0;
  let first: Day | null = null;
  let last: Day | null = null;
  for (const { day, amount, notSpending: kept } of lines) {
    const year = Number(day.slice(0, 4));
    const y = years.get(year) ?? { year, count: 0, paid: 0, received: 0 };
    years.set(year, y);
    y.count++;
    const cents = toCents(amount);
    if (cents < 0) {
      paid -= cents;
      y.paid -= cents;
    } else {
      received += cents;
      y.received += cents;
    }
    notSpending += toCents(kept);
    if (!first || day < first) first = day;
    if (!last || day > last) last = day;
  }
  const way = received > paid ? 'in' : 'out';
  const sign = way === 'in' ? 1 : -1;

  const now = Math.max(monthNumber(today), last ? monthNumber(last) : 0);
  const months = Array.from({ length: MONTHS }, (_, i) => ({
    month: monthName(now - MONTHS + 1 + i),
    amount: 0,
  }));
  const categories = new Map<string | null, number>();
  for (const { day, amount, parts } of lines) {
    const month = months[monthNumber(day) - now + MONTHS - 1];
    if (month) month.amount += sign * toCents(amount);
    for (const p of parts) {
      categories.set(
        p.categoryId,
        (categories.get(p.categoryId) ?? 0) + sign * toCents(p.amount),
      );
    }
  }

  return {
    count: lines.length,
    way,
    paid: fromCents(paid),
    received: fromCents(received),
    notSpending: fromCents(notSpending),
    first,
    last,
    years:
      first && last
        ? Array.from(
            {
              length: Number(last.slice(0, 4)) - Number(first.slice(0, 4)) + 1,
            },
            (_, i) => {
              const year = Number(last.slice(0, 4)) - i;
              const y = years.get(year);
              return {
                year,
                count: y?.count ?? 0,
                paid: fromCents(y?.paid ?? 0),
                received: fromCents(y?.received ?? 0),
              };
            },
          )
        : [],
    months: months.map((m) => ({ ...m, amount: fromCents(m.amount) })),
    usual: usualOf(lines, sign, now),
    categories: [...categories]
      .map(([categoryId, cents]) => ({ categoryId, amount: fromCents(cents) }))
      .filter((c) => c.amount > 0)
      .sort((a, b) => b.amount - a.amount),
  };
}

function usualOf(
  lines: PaymentLine[],
  sign: number,
  now: number,
): PayeeFigures['usual'] {
  const sameWay = lines.filter((l) => l.amount * sign > 0);
  const recent = sameWay.filter((l) => monthNumber(l.day) > now - YEAR);
  // For a place nobody went to for a year, what it was like before
  const used = recent.length ? recent : sameWay;
  if (!used.length) return null;
  const amounts = used.map((l) => Math.abs(l.amount));
  const amount = median(amounts);
  const oldest = Math.min(...used.map((l) => monthNumber(l.day)));
  const newest = recent.length
    ? now
    : Math.max(...used.map((l) => monthNumber(l.day)));
  const before = sameWay.some((l) => monthNumber(l.day) < oldest);
  return {
    amount,
    steady: amounts.every((a) => Math.abs(a - amount) <= amount * 0.02),
    count: used.length,
    months: recent.length && before ? YEAR : newest - oldest + 1,
  };
}
