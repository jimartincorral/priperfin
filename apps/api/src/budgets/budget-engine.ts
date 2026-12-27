/**
 * How a category's budget behaves over time. Pure functions: no database, no
 * clock.
 *
 * A budget is a timeline of states. Each covers the months up to and including
 * its `until`; the last one (`until: null`) is the latest decision and covers
 * everything after. Changing a budget from some month on closes the state
 * before it, so earlier months keep the figures they had.
 *
 * Rollover is part of the state: `rolloverFrom` is the month the running
 * balance starts from. What a month carries in is every budget since then
 * minus everything spent since then, so overspending carries over as well.
 * Starting again from zero is a change of state too, with a newer
 * `rolloverFrom`, and therefore leaves the months before it alone.
 */

/** YYYY-MM, which sorts and compares as text. */
export type Month = string;

export const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

export const BUDGET_PERIODS = ['MONTHLY', 'YEARLY'] as const;
export type BudgetPeriod = (typeof BUDGET_PERIODS)[number];

export interface BudgetState {
  /** Per month or per year, by `period`. Null when there is no budget. */
  amount: number | null;
  period: BudgetPeriod;
  /** Only monthly budgets roll over: a yearly one already pools its months. */
  rolloverFrom: Month | null;
}

export interface TimelineEntry extends BudgetState {
  /** The last month it applies to, or null for the latest state. */
  until: Month | null;
}

/** What was spent on the category in a month, net of refunds. */
export type SpentIn = (month: Month) => number;

/** A budget measured against what was spent in some period. */
export interface BudgetFigures {
  period: BudgetPeriod;
  /** The period's own budget, before anything carried into it. */
  budget: number;
  rollover: boolean;
  /** Carried in from before: negative after overspending. */
  carry: number;
  /** `budget` + `carry`. */
  available: number;
  spent: number;
  remaining: number;
  over: boolean;
  /**
   * How many of the period's months had a budget. Only those months' spending
   * counts, so a budget set in October is not held against January.
   */
  budgetedMonths: number;
}

export const round2 = (n: number) => Math.round(n * 100) / 100;

export function toMonth(year: number, month: number): Month {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
}

export function monthOf(date: Date): Month {
  return toMonth(date.getUTCFullYear(), date.getUTCMonth() + 1);
}

export function addMonths(month: Month, count: number): Month {
  const [year, m] = month.split('-').map(Number);
  const index = year * 12 + (m - 1) + count;
  return toMonth(Math.floor(index / 12), (index % 12) + 1);
}

/** `count` months in a row, starting with `first`. */
export function monthSpan(first: Month, count: number): Month[] {
  return Array.from({ length: Math.max(0, count) }, (_, i) =>
    addMonths(first, i),
  );
}

function normalise(state: BudgetState): BudgetState {
  const amount =
    state.amount !== null && state.amount > 0 ? round2(state.amount) : null;
  return {
    amount,
    period: state.period,
    rolloverFrom:
      amount !== null && state.period === 'MONTHLY' ? state.rolloverFrom : null,
  };
}

const same = (a: BudgetState, b: BudgetState) =>
  a.amount === b.amount &&
  a.rolloverFrom === b.rolloverFrom &&
  // With no budget the period says nothing
  (a.period === b.period || a.amount === null);

/** Sorted, with every state normalised and equal neighbours joined. */
function tidy(timeline: TimelineEntry[]): TimelineEntry[] {
  const sorted = [...timeline].sort((a, b) => {
    if (a.until === b.until) return 0;
    if (a.until === null) return 1;
    if (b.until === null) return -1;
    return a.until < b.until ? -1 : 1;
  });
  const result: TimelineEntry[] = [];
  for (const entry of sorted) {
    const next = { ...normalise(entry), until: entry.until };
    const last = result[result.length - 1];
    if (last && same(last, next)) result.pop();
    result.push(next);
  }
  return result;
}

function entryAt(timeline: TimelineEntry[], month: Month): TimelineEntry {
  const entry = timeline.find((e) => e.until === null || e.until >= month);
  if (!entry) throw new Error('A budget timeline must end with an open state');
  return entry;
}

/** What applied, or will apply, in a month. */
export function stateAt(timeline: TimelineEntry[], month: Month): BudgetState {
  const { amount, period, rolloverFrom } = entryAt(timeline, month);
  return { amount, period, rolloverFrom };
}

/** The change after `month` that is already decided, if there is one. */
export function nextChange(
  timeline: TimelineEntry[],
  month: Month,
): (BudgetState & { from: Month }) | null {
  const { until } = entryAt(timeline, month);
  if (until === null) return null;
  const from = addMonths(until, 1);
  return { from, ...stateAt(timeline, from) };
}

/** Applies `change` to every state from a month on, leaving the rest alone. */
function patchFrom(
  timeline: TimelineEntry[],
  from: Month,
  change: (state: BudgetState) => BudgetState,
): TimelineEntry[] {
  const before = addMonths(from, -1);
  const kept = timeline.filter((e) => e.until !== null && e.until < from);
  const later = timeline.filter((e) => e.until === null || e.until >= from);
  if (kept[kept.length - 1]?.until !== before) {
    kept.push({ ...stateAt(timeline, before), until: before });
  }
  return tidy([...kept, ...later.map((e) => ({ ...e, ...change(e) }))]);
}

export interface BudgetChange {
  amount: number | null;
  period: BudgetPeriod;
  rollover: boolean;
  /** The first month it applies to. */
  month: Month;
  /** Also give every earlier month this amount and period. */
  allMonths?: boolean;
}

/**
 * A new budget from `change.month` on, replacing anything already planned
 * after it. Rollover that was on stays on with its running balance; switched
 * on now, it starts from `change.month`, even with `allMonths`, because
 * nobody tracked the months before it that way.
 */
export function changeBudget(
  timeline: TimelineEntry[],
  change: BudgetChange,
): TimelineEntry[] {
  const { amount, period, rollover, month, allMonths } = change;
  const base = allMonths
    ? tidy(timeline.map((e) => ({ ...e, amount, period })))
    : timeline;
  const rolloverFrom = rollover
    ? (stateAt(base, month).rolloverFrom ?? month)
    : null;
  return patchFrom(base, month, () => ({ amount, period, rolloverFrom }));
}

/** Drops the running balance: `month` starts again with only its own budget. */
export function restartRollover(
  timeline: TimelineEntry[],
  month: Month,
): TimelineEntry[] {
  return patchFrom(timeline, month, (state) => ({
    ...state,
    rolloverFrom:
      state.rolloverFrom === null || state.rolloverFrom > month
        ? state.rolloverFrom
        : month,
  }));
}

/** A state's budget for one month, a yearly one spread over its twelve. */
const perMonth = (state: BudgetState) =>
  (state.amount ?? 0) / (state.period === 'YEARLY' ? 12 : 1);

/** What the months before `month` left behind for it. */
export function carryInto(
  timeline: TimelineEntry[],
  month: Month,
  spentIn: SpentIn,
): number {
  const { rolloverFrom } = stateAt(timeline, month);
  if (rolloverFrom === null) return 0;
  let carry = 0;
  for (let m = rolloverFrom; m < month; m = addMonths(m, 1)) {
    carry += perMonth(stateAt(timeline, m)) - spentIn(m);
  }
  return round2(carry);
}

/**
 * The first month whose spending is needed for `month`'s figures: the start of
 * the running balance, or January for a yearly budget.
 */
export function spendNeededFrom(
  timeline: TimelineEntry[],
  month: Month,
): Month {
  const { period, rolloverFrom } = stateAt(timeline, month);
  if (period === 'YEARLY') return `${month.slice(0, 4)}-01`;
  return rolloverFrom !== null && rolloverFrom < month ? rolloverFrom : month;
}

function figures(
  base: Pick<BudgetFigures, 'period' | 'rollover' | 'budgetedMonths'>,
  budget: number,
  carry: number,
  spent: number,
): BudgetFigures {
  const available = round2(budget + carry);
  // Refunds can exceed the spend they offset. The screens show that as nothing
  // spent; the running balance still counts it in full.
  const shown = round2(Math.max(0, spent));
  const remaining = round2(available - shown);
  return {
    ...base,
    budget: round2(budget),
    carry,
    available,
    spent: shown,
    remaining,
    over: remaining < 0,
  };
}

/**
 * One month. A yearly budget is measured on the year up to and including that
 * month, so one large bill is not an overspent month.
 *
 * `carriedSpend` is what the running balance counts, when that differs from
 * `spentIn`: a view of a single account still carries over the whole budget.
 */
export function monthFigures(
  timeline: TimelineEntry[],
  month: Month,
  spentIn: SpentIn,
  carriedSpend: SpentIn = spentIn,
): BudgetFigures | null {
  const state = stateAt(timeline, month);
  if (state.amount === null) return null;
  const base = {
    period: state.period,
    rollover: state.rolloverFrom !== null,
    budgetedMonths: 1,
  };
  if (state.period === 'YEARLY') {
    const soFar = monthSpan(
      `${month.slice(0, 4)}-01`,
      Number(month.slice(5, 7)),
    );
    const spent = soFar.reduce((sum, m) => sum + spentIn(m), 0);
    return figures(base, state.amount, 0, spent);
  }
  return figures(
    base,
    state.amount,
    carryInto(timeline, month, carriedSpend),
    spentIn(month),
  );
}

/**
 * A calendar year: twelve monthly budgets, whatever each of them was, or the
 * yearly budget the year ends with. What was carried into January counts too,
 * unless the running balance was restarted during the year.
 */
export function yearFigures(
  timeline: TimelineEntry[],
  year: number,
  spentIn: SpentIn,
  carriedSpend: SpentIn = spentIn,
): BudgetFigures | null {
  const january = toMonth(year, 1);
  const months = monthSpan(january, 12);
  const last = stateAt(timeline, toMonth(year, 12));

  if (last.period === 'YEARLY' && last.amount !== null) {
    const spent = months.reduce((sum, m) => sum + spentIn(m), 0);
    return figures(
      { period: 'YEARLY', rollover: false, budgetedMonths: 12 },
      last.amount,
      0,
      spent,
    );
  }

  const total = sumBudgeted(timeline, months, spentIn);
  if (!total) return null;
  const { rolloverFrom } = last;
  const unbroken =
    rolloverFrom !== null &&
    stateAt(timeline, january).rolloverFrom === rolloverFrom;
  return figures(
    {
      period: 'MONTHLY',
      rollover: rolloverFrom !== null,
      budgetedMonths: total.count,
    },
    total.budget,
    unbroken ? carryInto(timeline, january, carriedSpend) : 0,
    total.spent,
  );
}

/** A typical month of a longer period: average budget against average spend. */
export function averageFigures(
  timeline: TimelineEntry[],
  months: Month[],
  spentIn: SpentIn,
): BudgetFigures | null {
  const total = sumBudgeted(timeline, months, spentIn);
  if (!total) return null;
  return figures(
    { period: 'MONTHLY', rollover: false, budgetedMonths: total.count },
    total.budget / total.count,
    0,
    total.spent / total.count,
  );
}

function sumBudgeted(
  timeline: TimelineEntry[],
  months: Month[],
  spentIn: SpentIn,
): { budget: number; spent: number; count: number } | null {
  let budget = 0;
  let spent = 0;
  let count = 0;
  for (const month of months) {
    const state = stateAt(timeline, month);
    if (state.amount === null) continue;
    budget += perMonth(state);
    spent += spentIn(month);
    count++;
  }
  return count > 0 ? { budget, spent, count } : null;
}
