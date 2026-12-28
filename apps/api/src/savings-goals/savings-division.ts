/**
 * How money that is saved but belongs to no goal yet could be divided: the
 * goal with the nearest date is filled first, then the next one. Pure;
 * SavingsPotService loads what it needs and the user has the last word.
 */
import { fromCents, toCents, type Day } from '../monthly-balances/ledger';

/** Months an evergreen goal gets when it does not say; as on the Goals screen. */
const EVERGREEN_MONTHS = 12;
/** Less than this is interest and rounding, not worth a question. */
export const WORTH_DIVIDING = 1;

export interface GoalFacts {
  id: string;
  name: string;
  targetAmount: number;
  savedAmount: number;
  startDate: Date;
  targetDate: Date | null;
  isEvergreen: boolean;
  targetMonths: number | null;
}

export interface GoalShare {
  goalId: string;
  name: string;
  targetAmount: number;
  savedAmount: number;
  /** When it should be full; null when it has no date. */
  due: Day | null;
  /** What it would get. */
  amount: number;
}

export interface Division {
  shares: GoalShare[];
  /** What is left once every goal is full. */
  left: number;
}

const dayOf = (date: Date): Day => date.toISOString().slice(0, 10);

/** The day a goal should be full. */
export function dueDay(goal: GoalFacts): Day | null {
  if (!goal.isEvergreen) return goal.targetDate && dayOf(goal.targetDate);
  const months =
    goal.targetMonths && goal.targetMonths > 0
      ? goal.targetMonths
      : EVERGREEN_MONTHS;
  const { startDate: start } = goal;
  // The last day of a shorter month, never the first days of the next one
  const last = new Date(
    Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + months + 1, 0),
  );
  const day = Math.min(start.getUTCDate(), last.getUTCDate());
  return dayOf(new Date(last.setUTCDate(day)));
}

/** Null when there is nothing worth dividing or no goal that needs it. */
export function divide(goals: GoalFacts[], available: number): Division | null {
  if (available < WORTH_DIVIDING) return null;
  const open = goals
    .map((goal) => ({ goal, due: dueDay(goal) }))
    .filter(({ goal }) => toCents(goal.targetAmount - goal.savedAmount) > 0)
    .sort(
      (a, b) =>
        (a.due ?? '9999').localeCompare(b.due ?? '9999') ||
        a.goal.name.localeCompare(b.goal.name),
    );
  if (open.length === 0) return null;

  let left = toCents(available);
  const shares: GoalShare[] = open.map(({ goal, due }) => {
    const cents = Math.min(left, toCents(goal.targetAmount - goal.savedAmount));
    left -= cents;
    return {
      goalId: goal.id,
      name: goal.name,
      targetAmount: goal.targetAmount,
      savedAmount: goal.savedAmount,
      due,
      amount: fromCents(cents),
    };
  });
  return { shares, left: fromCents(left) };
}
