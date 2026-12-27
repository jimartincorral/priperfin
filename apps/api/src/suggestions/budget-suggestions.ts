import {
  addMonths,
  BudgetPeriod,
  Month,
  monthSpan,
  nextChange,
  stateAt,
} from '../budgets/budget-engine';
import type { BudgetFacts } from '../budgets/budgets.service';

/**
 * Budgets worth adding or changing, judged by complete months only: the month
 * under way always looks underspent. Pure functions.
 */

export interface BudgetSuggestion {
  /**
   * - budget-new: there is none, and money goes there regularly.
   * - budget-raise / budget-lower: it has not matched the spending for months.
   * - budget-yearly: a monthly budget on something paid a few times a year.
   */
  kind: 'budget-new' | 'budget-raise' | 'budget-lower' | 'budget-yearly';
  categoryId: string;
  amount: number;
  period: BudgetPeriod;
  /** What it replaces. */
  current: number | null;
  /** A typical month, or the last twelve together for a yearly budget. */
  typical: number;
  /** In how many of the `months` looked at it went over, stayed well under,
   * or (new and yearly ones) had spending at all. */
  count: number;
  months: number;
}

const RECENT = 6;
/** Below this part of all spending a budget is not worth the attention. */
const MATERIAL = 0.03;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/** Up to a round figure, the way people set budgets. */
export function roundUp(amount: number): number {
  const step = amount < 50 ? 5 : amount < 200 ? 10 : amount < 1000 ? 25 : 50;
  return Math.ceil((amount - 0.005) / step) * step;
}

export function suggestBudgets(
  facts: BudgetFacts[],
  /** The month under way. */
  current: Month,
  /** The first complete month there are transactions for. */
  dataFrom: Month,
): BudgetSuggestion[] {
  const last = addMonths(current, -1);
  const complete = (count: number) =>
    monthSpan(addMonths(last, 1 - count), count).filter((m) => m >= dataFrom);
  const recent = complete(RECENT);
  const year = complete(12);
  if (recent.length < 3) return [];

  const top = facts.filter((f) => !f.parentId);
  const everything = recent.map((m) => sum(top.map((f) => f.spentIn(m))));
  const material = median(everything) * MATERIAL;
  const has = (f: BudgetFacts) => stateAt(f.timeline, current).amount !== null;
  const byId = new Map(facts.map((f) => [f.categoryId, f]));
  const groupsWithParts = new Set(
    facts.filter((f) => f.parentId && has(f)).map((f) => f.parentId),
  );

  const found: BudgetSuggestion[] = [];
  for (const f of facts) {
    // A change that is already planned is the user's answer.
    if (nextChange(f.timeline, current)) continue;
    const { amount, period, rolloverFrom } = stateAt(f.timeline, current);
    const spentIn = (months: Month[]) =>
      months.map((m) => Math.max(0, f.spentIn(m)));
    const yearly = spentIn(year);
    const yearTotal = sum(yearly);
    const active = yearly.filter((v) => v > 0).length;
    const add = (
      kind: BudgetSuggestion['kind'],
      s: Omit<BudgetSuggestion, 'kind' | 'categoryId' | 'current'>,
    ) => found.push({ kind, categoryId: f.categoryId, current: amount, ...s });

    if (amount === null) {
      const parent = f.parentId ? byId.get(f.parentId) : undefined;
      // The group's budget covers it; or the group is budgeted part by part,
      // and then it is the parts that can lack one.
      if (parent && (has(parent) || !groupsWithParts.has(f.parentId))) continue;
      if (groupsWithParts.has(f.categoryId)) continue;
      const months = spentIn(recent);
      const used = months.filter((v) => v > 0).length;
      const typical = median(months);
      if (recent.length >= 4 && used >= recent.length - 1) {
        if (typical < material) continue;
        add('budget-new', {
          amount: roundUp(typical),
          period: 'MONTHLY',
          typical,
          count: used,
          months: recent.length,
        });
      } else if (year.length === 12 && active > 0 && active <= 4) {
        // Seen the year before too, or it was a one-off.
        const before = monthSpan(addMonths(last, -23), 12);
        if (before[0] < dataFrom || yearTotal < material * 12) continue;
        const earlier = sum(spentIn(before));
        if (earlier < yearTotal / 2 || earlier > yearTotal * 2) continue;
        add('budget-new', {
          amount: roundUp(yearTotal),
          period: 'YEARLY',
          typical: yearTotal,
          count: active,
          months: 12,
        });
      }
      continue;
    }

    // Only months under the budget as it is now can speak against it.
    let held = 0;
    for (let m = last; m >= dataFrom && held < 12; m = addMonths(m, -1)) {
      const then = stateAt(f.timeline, m);
      if (then.amount !== amount || then.period !== period) break;
      held++;
    }
    if (held < 3) continue;

    if (period === 'YEARLY') {
      if (year.length < 12 || yearTotal === 0) continue;
      const next = roundUp(yearTotal);
      const s = {
        amount: next,
        period,
        typical: yearTotal,
        count: active,
        months: 12,
      };
      if (yearTotal > amount * 1.1) add('budget-raise', s);
      else if (yearTotal < amount * 0.6 && next < amount)
        add('budget-lower', s);
      continue;
    }

    const months = spentIn(recent.slice(-held));
    const typical = median(months);
    if (rolloverFrom !== null) {
      // Saving up is the point, so low months say nothing; a budget that
      // cannot keep up on average does.
      const average = sum(months) / months.length;
      if (months.length >= 4 && average > amount * 1.1) {
        add('budget-raise', {
          amount: roundUp(average),
          period,
          typical: average,
          count: months.filter((v) => v > amount).length,
          months: months.length,
        });
      }
      continue;
    }
    const over = months.filter((v) => v > amount * 1.05).length;
    if (year.length === 12 && active > 0 && active <= 4) {
      if (yearly.some((v) => v > amount)) {
        add('budget-yearly', {
          amount: roundUp(yearTotal),
          period: 'YEARLY',
          typical: yearTotal,
          count: active,
          months: 12,
        });
      }
    } else if (
      over >= 3 &&
      over / months.length >= 0.6 &&
      typical > amount * 1.1
    ) {
      add('budget-raise', {
        amount: roundUp(typical),
        period,
        typical,
        count: over,
        months: months.length,
      });
    } else if (months.length >= 4) {
      const most = Math.max(...months);
      const next = roundUp(most);
      if (most > 0 && most < amount * 0.75 && next <= amount * 0.8) {
        add('budget-lower', {
          amount: next,
          period,
          typical,
          count: months.length,
          months: months.length,
        });
      }
    }
  }

  const perMonth = (s: BudgetSuggestion, value: number) =>
    s.period === 'YEARLY' ? value / 12 : value;
  const weight = (s: BudgetSuggestion) =>
    s.kind === 'budget-yearly'
      ? s.amount / 12
      : Math.abs(perMonth(s, s.amount) - perMonth(s, s.current ?? 0));
  return found.sort((a, b) => weight(b) - weight(a));
}
