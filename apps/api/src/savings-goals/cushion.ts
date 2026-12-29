/**
 * How many months the savings would last if no more money came in. Pure;
 * CushionCostsService and CushionService load what it needs.
 *
 * What a month costs is what really leaves the accounts, so unlike in the
 * reports a loan payment counts whole: the bank asks for all of it. What could
 * be stopped at once does not count: early repayments, savings, investments.
 * Nor does what the user marked as exceptional.
 */
import { addMonths, type Month } from '../budgets/budget-engine';
import { toCents } from '../monthly-balances/ledger';

/** Months a cost is the average of, so that yearly bills are in it. */
export const COST_MONTHS = 12;
/** With fewer, one large bill would say too much. */
export const COST_LEAST = 3;

export interface CostLine {
  month: Month;
  /** Null: it has none. */
  categoryId: string | null;
  /** As booked: below zero is money out, above it a refund. */
  amount: number;
  /** A payment of a loan. */
  loan: boolean;
}

/** Per month, in cents. */
export interface MonthlyCosts {
  months: Month[];
  all: number[];
  /** Loan payments, and the categories that are essential. */
  essential: number[];
  loans: number[];
  /** Each category on its own, without its loan payments. */
  categories: Map<string, number[]>;
}

/** The complete months that say what a month costs. */
export function costMonths(firstRecorded: Month | null, now: Month): Month[] {
  const months: Month[] = [];
  if (!firstRecorded) return months;
  // The first month recorded is seldom a whole one
  for (let m = addMonths(firstRecorded, 1); m < now; m = addMonths(m, 1)) {
    months.push(m);
  }
  return months;
}

export function monthlyCosts(
  lines: CostLine[],
  months: Month[],
  isEssential: (categoryId: string) => boolean,
): MonthlyCosts {
  const at = new Map(months.map((month, i) => [month, i]));
  const nothing = () => months.map(() => 0);
  const loans = nothing();
  const uncategorized = nothing();
  const categories = new Map<string, number[]>();
  for (const { month, categoryId, amount, loan } of lines) {
    const i = at.get(month);
    if (i === undefined) continue;
    let list = loan ? loans : uncategorized;
    if (!loan && categoryId) {
      list = categories.get(categoryId) ?? nothing();
      categories.set(categoryId, list);
    }
    list[i] -= toCents(amount);
  }
  // A refund takes off what was spent, and never more than that
  const lists = [loans, uncategorized, ...categories.values()];
  for (const list of lists) {
    list.forEach((cents, i) => (list[i] = Math.max(0, cents)));
  }
  const add = (some: number[][]) =>
    months.map((_, i) => some.reduce((sum, list) => sum + list[i], 0));
  return {
    months,
    all: add(lists),
    essential: add([
      loans,
      ...[...categories].flatMap(([id, list]) =>
        isEssential(id) ? [list] : [],
      ),
    ]),
    loans,
    categories,
  };
}

/** What a month cost on average, as known at the end of month `i`. In cents. */
export function averageUntil(costs: number[], i: number): number | null {
  const known = costs.slice(Math.max(0, i + 1 - COST_MONTHS), i + 1);
  if (known.length < COST_LEAST) return null;
  return Math.round(known.reduce((sum, c) => sum + c, 0) / known.length);
}

/**
 * The months some savings cover, to a tenth and never rounded up. Null: it is
 * not known, or nothing has to be covered.
 */
export function monthsCovered(
  savings: number,
  cost: number | null,
): number | null {
  if (!cost) return null;
  return Math.floor((Math.max(0, savings) * 10) / cost) / 10;
}

/** What a goal of so many months needs: whole units, so cents never matter. */
export const cushionAmount = (cost: number, months: number) =>
  Math.ceil((cost * months) / 100);
