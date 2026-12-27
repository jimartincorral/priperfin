import { Prisma } from '../generated/client';
import {
  BudgetPeriod,
  Month,
  nextChange,
  stateAt,
  TimelineEntry,
} from './budget-engine';

/** Everything a category's budget timeline is stored in. */
export const BUDGET_SELECT = {
  budget: true,
  budgetPeriod: true,
  budgetRolloverFrom: true,
  budgetHistory: {
    select: {
      untilMonth: true,
      budget: true,
      period: true,
      rolloverFrom: true,
    },
  },
} satisfies Prisma.CategorySelect;

export type BudgetRecord = Prisma.CategoryGetPayload<{
  select: typeof BUDGET_SELECT;
}>;

/** The engine's timeline for a stored category, oldest state first. */
export function toTimeline(category: BudgetRecord): TimelineEntry[] {
  const history = [...category.budgetHistory]
    .sort((a, b) => (a.untilMonth < b.untilMonth ? -1 : 1))
    .map((h) => ({
      until: h.untilMonth,
      amount: h.budget?.toNumber() ?? null,
      period: h.period as BudgetPeriod,
      rolloverFrom: h.rolloverFrom,
    }));
  return [
    ...history,
    {
      until: null,
      amount: category.budget?.toNumber() ?? null,
      period: category.budgetPeriod as BudgetPeriod,
      rolloverFrom: category.budgetRolloverFrom,
    },
  ];
}

/** What to store for a timeline: the latest state, and the ones before it. */
export function fromTimeline(timeline: TimelineEntry[]) {
  const latest = timeline[timeline.length - 1];
  return {
    latest: {
      budget: latest.amount,
      budgetPeriod: latest.period,
      budgetRolloverFrom: latest.rolloverFrom,
    },
    history: timeline.slice(0, -1).map((entry) => ({
      untilMonth: entry.until as Month,
      budget: entry.amount,
      period: entry.period,
      rolloverFrom: entry.rolloverFrom,
    })),
  };
}

/** A category's budget as one month sees it, for the category endpoints. */
export function budgetInMonth(category: BudgetRecord, month: Month) {
  const timeline = toTimeline(category);
  const state = stateAt(timeline, month);
  const next = nextChange(timeline, month);
  return {
    budget: state.amount,
    budgetPeriod: state.period,
    budgetRollover: state.rolloverFrom !== null,
    budgetRolloverFrom: state.rolloverFrom,
    /** A change already decided for a later month. */
    budgetNext: next && {
      from: next.from,
      budget: next.amount,
      period: next.period,
      rollover: next.rolloverFrom !== null,
    },
  };
}
