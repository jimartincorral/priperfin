/**
 * What really reaches the savings each month, and when the goals will be full
 * if it goes on like that. Pure; SavingsPaceService loads what it needs.
 *
 * Money fills the goals as the user has it divided: the nearest date first
 * (savings-division.ts). A goal for a loan's last payment or a bill lets go of
 * its money on the day that is due, and a bill then starts again.
 */
import { addMonths, type Month } from '../budgets/budget-engine';
import { fromCents, toCents, type Day } from '../monthly-balances/ledger';
import { dueDay, type GoalFacts } from './savings-division';

/**
 * Complete months the pace is the average of. Six always hold one of the two
 * extra salaries many people get, and still notice a change within the year.
 */
export const PACE_MONTHS = 6;
/** With fewer, one large transfer would say too much. */
export const PACE_LEAST = 3;
/** How far ahead it looks. */
const HORIZON = 360;

/** Money into (or, negative, out of) the accounts and investments saved in. */
export interface SavingsMove {
  day: Day;
  amount: number;
}

/** What savings paid for when a goal was reached. */
export interface GoalSpent {
  day: Day;
  amount: number;
}

/** Paid (below zero) or received, and marked as exceptional by the user. */
export interface ExceptionalMove {
  day: Day;
  amount: number;
  /** In an account that is saved in, so it is one of the moves. */
  direct: boolean;
}

export interface PaceMonth {
  month: Month;
  /** Put in less taken out; without what paid for a goal or was exceptional. */
  amount: number;
}

export interface Pace {
  /** On average, per month; null while too few months are known. */
  monthly: number | null;
  /** The complete months it comes from, oldest first. */
  months: PaceMonth[];
  /** The first month in which it is known; null when it never moved. */
  knownFrom: Month | null;
  /** Taken out for goals that were paid, which `months` leave out. */
  forGoals: number;
  /** Exceptional money that left and that arrived, left out as well. */
  exceptional: { out: number; in: number };
  /** The same for this month until today. */
  soFar: number;
  /** What part of a month's money has arrived by the end of each day. */
  arrivedBy: (dayOfMonth: number) => number;
}

const monthOf = (day: Day): Month => day.slice(0, 7);
const dayNumber = (day: Day) => Number(day.slice(8));
const sum = (values: Iterable<number>) =>
  [...values].reduce((total, value) => total + value, 0);

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  if (!sorted.length) return 0;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

export function paceOf(
  moves: SavingsMove[],
  spent: GoalSpent[],
  today: Day,
  exceptional: ExceptionalMove[] = [],
): Pace {
  // By day, so that money moved from one savings account to another is nothing
  const perDay = new Map<Day, number>();
  for (const { day, amount } of moves) {
    if (day > today) continue;
    perDay.set(day, (perDay.get(day) ?? 0) + toCents(amount));
  }

  const thisMonth = monthOf(today);
  const start = [...perDay.keys()].sort()[0];
  // The first month recorded is seldom a whole one
  const first = start ? addMonths(monthOf(start), 1) : thisMonth;
  const oldest = addMonths(thisMonth, -PACE_MONTHS);
  const from = first > oldest ? first : oldest;
  const complete: Month[] = [];
  for (let month = from; month < thisMonth; month = addMonths(month, 1)) {
    complete.push(month);
  }

  /** What left (-1) or arrived (1) in a month. */
  const moved = (month: Month, way: 1 | -1) =>
    sum(
      [...perDay].flatMap(([day, cents]) =>
        monthOf(day) === month && cents * way > 0 ? [cents * way] : [],
      ),
    );
  /** Takes it off what moved in that month, the largest first. */
  const takeOff = (month: Month, way: 1 | -1, cents: number) => {
    let left = cents;
    const days = [...perDay]
      .filter(([day, c]) => monthOf(day) === month && c * way > 0)
      .sort(([, a], [, b]) => (b - a) * way);
    for (const [day, c] of days) {
      const part = Math.min(left, c * way);
      perDay.set(day, c - part * way);
      left -= part;
    }
  };
  const counts = (month: Month) => month >= from && month < thisMonth;

  // What a goal was for is not saving less. It may have left the savings a
  // month before it was paid, and never more than did leave.
  let forGoals = 0;
  for (const { day, amount } of spent) {
    let left = toCents(amount);
    for (const month of [monthOf(day), addMonths(monthOf(day), -1)]) {
      const taken = Math.min(left, moved(month, -1));
      if (taken <= 0) continue;
      left -= taken;
      takeOff(month, -1, taken);
      if (counts(month)) forGoals += taken;
    }
  }

  // Nor is what was exceptional. Paid from an account that is saved in, all of
  // it left there; otherwise only what moved beyond a usual month can be it.
  const apart = { out: 0, in: 0 };
  const setApart = (month: Month, way: 1 | -1, cents: number) => {
    if (counts(month)) apart[way < 0 ? 'out' : 'in'] += cents;
  };
  for (const { day, amount, direct } of exceptional) {
    if (!direct || !perDay.has(day)) continue;
    const cents = toCents(amount);
    perDay.set(day, perDay.get(day)! - cents);
    setApart(monthOf(day), cents < 0 ? -1 : 1, Math.abs(cents));
  }
  const usually = {
    out: median(complete.map((month) => moved(month, -1))),
    in: median(complete.map((month) => moved(month, 1))),
  };
  for (const { day, amount, direct } of exceptional) {
    if (direct) continue;
    const way = amount < 0 ? -1 : 1;
    const usual = way < 0 ? usually.out : usually.in;
    let left = Math.abs(toCents(amount));
    // Taken out before it was paid, or put in after it was received
    for (const month of [monthOf(day), addMonths(monthOf(day), way)]) {
      const taken = Math.min(left, Math.round(moved(month, way) - usual));
      if (taken <= 0) continue;
      left -= taken;
      takeOff(month, way, taken);
      setApart(month, way, taken);
    }
  }

  const net = new Map<Month, number>();
  for (const [day, cents] of perDay) {
    net.set(monthOf(day), (net.get(monthOf(day)) ?? 0) + cents);
  }
  const months = complete.map((month): PaceMonth => ({
    month,
    amount: fromCents(net.get(month) ?? 0),
  }));
  const known = months.length >= PACE_LEAST;

  const arrivals = [...perDay].filter(
    ([day, cents]) => cents > 0 && monthOf(day) >= from && day < thisMonth,
  );
  const arrived = sum(arrivals.map(([, cents]) => cents));
  return {
    monthly: known
      ? fromCents(
          Math.round(sum(months.map((m) => toCents(m.amount))) / months.length),
        )
      : null,
    months,
    knownFrom: start ? addMonths(first, PACE_LEAST) : null,
    forGoals: fromCents(forGoals),
    exceptional: { out: fromCents(apart.out), in: fromCents(apart.in) },
    soFar: fromCents(net.get(thisMonth) ?? 0),
    arrivedBy: (dayOfMonth) =>
      arrived
        ? sum(
            arrivals
              .filter(([day]) => dayNumber(day) <= dayOfMonth)
              .map(([, cents]) => cents),
          ) / arrived
        : 0,
  };
}

export interface PacedGoal extends GoalFacts {
  /** A payment on a fixed day, and after how many months it comes again. */
  pays: { every: number | null } | null;
  /** That payment has been made. */
  settled: boolean;
}

export interface GoalForecast {
  goalId: string;
  /** What no goal has yet is enough for it: it only has to be divided. */
  ready: boolean;
  /** The month it is full; null: not within thirty years. */
  full: Month | null;
  /** Months after its date, for a date the user chose. */
  late: number;
  /** What is missing on the day of a payment. */
  short: number;
}

export interface Savings {
  /** What no goal has yet; below zero when goals hold more than there is. */
  unassigned: number;
  monthly: number;
  soFar: number;
  arrivedBy: (dayOfMonth: number) => number;
}

const monthsBetween = (from: Month, to: Month) => {
  const [a, b] = [from, to].map((month) => {
    const [year, m] = month.split('-').map(Number);
    return year * 12 + m;
  });
  return b - a;
};

interface Open {
  goal: PacedGoal;
  need: number;
  due: Day;
  forecast: GoalForecast | null;
}

/** When each goal that is not full yet will be. */
export function forecast(
  goals: PacedGoal[],
  savings: Savings,
  today: Day,
): GoalForecast[] {
  const thisMonth = monthOf(today);
  const never = '9999-12-31';
  let open: Open[] = goals.flatMap((goal): Open[] => {
    const due = dueDay(goal) ?? never;
    const target = toCents(goal.targetAmount);
    if (goal.settled) {
      const every = goal.pays?.every;
      // A bill that was just paid is saved for again
      return every
        ? [{ goal, need: target, due: later(due, every), forecast: null }]
        : [];
    }
    const need = Math.max(0, target - toCents(goal.savedAmount));
    return [
      {
        goal,
        need,
        // One that should have been paid by now still has to be
        due: goal.pays && due < today ? today : due,
        forecast: need
          ? { goalId: goal.id, ready: false, full: null, late: 0, short: 0 }
          : null,
      },
    ];
  });
  const found = open.flatMap((o) => o.forecast ?? []);

  const monthly = Math.max(0, toCents(savings.monthly));
  let free = toCents(savings.unassigned);
  const fill = (month: Month) => {
    open.sort(
      (a, b) =>
        a.due.localeCompare(b.due) || a.goal.name.localeCompare(b.goal.name),
    );
    for (const o of open) {
      if (free <= 0) return;
      const cents = Math.min(free, o.need);
      o.need -= cents;
      free -= cents;
      if (!o.need && o.forecast && !o.forecast.full) o.forecast.full = month;
    }
  };

  fill(thisMonth);
  for (const { need, forecast: result } of open) {
    if (result) result.ready = !need;
  }

  for (let i = 0; i <= HORIZON; i++) {
    const month = addMonths(thisMonth, i);
    // What came this month already is in the savings
    const soFar = i ? 0 : Math.max(0, toCents(savings.soFar));
    let given = soFar;
    const arrive = (cents: number) => {
      free += Math.max(0, cents - given);
      given = Math.max(given, cents);
      fill(month);
    };

    for (;;) {
      const next = open
        .filter((o) => o.goal.pays && monthOf(o.due) === month)
        .sort((a, b) => a.due.localeCompare(b.due))[0];
      if (!next) break;
      arrive(Math.round(monthly * savings.arrivedBy(dayNumber(next.due))));
      if (next.forecast) next.forecast.short = fromCents(next.need);
      const every = next.goal.pays!.every;
      open = open.filter((o) => o !== next);
      if (every) {
        open.push({
          ...next,
          need: toCents(next.goal.targetAmount),
          due: later(next.due, every),
          forecast: null,
        });
      }
    }
    arrive(monthly);
    if (!open.some((o) => o.forecast && o.need)) break;
  }

  for (const { goal, due, forecast: result } of open) {
    // One without a date of its own has none to miss
    if (!result?.full || goal.pays || goal.isEvergreen || due === never) {
      continue;
    }
    result.late = Math.max(0, monthsBetween(monthOf(due), result.full));
  }
  return found;
}

/** The same day some months on, or the last of a shorter month. */
function later(day: Day, months: number): Day {
  const month = addMonths(monthOf(day), months);
  const [year, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return `${month}-${String(Math.min(dayNumber(day), last)).padStart(2, '0')}`;
}

/** Whether it will not be there in time. */
export const missed = (f: GoalForecast, dated: boolean) =>
  !f.ready && (f.short > 0 || f.late > 0 || (dated && !f.full));

/**
 * The least per month with which every goal is full in time, when it is not
 * with the pace there is. Leaves out those due before next month, which no
 * monthly amount can still help. Null: no need, or it cannot be done.
 */
export function enough(
  goals: PacedGoal[],
  savings: Savings,
  today: Day,
): number | null {
  const next = `${addMonths(monthOf(today), 1)}-01`;
  const dated = new Set(
    goals
      .filter((g) => !g.isEvergreen && (dueDay(g) ?? '') >= next)
      .map((g) => g.id),
  );
  const inTime = (cents: number) =>
    forecast(goals, { ...savings, monthly: fromCents(cents) }, today).every(
      (f) => !dated.has(f.goalId) || !missed(f, true),
    );

  let low = Math.max(0, toCents(savings.monthly));
  if (inTime(low)) return null;
  let high =
    toCents(Math.max(0, savings.soFar) + Math.max(0, -savings.unassigned)) +
    2 * sum(goals.map((g) => toCents(g.targetAmount)));
  if (!inTime(high)) return null;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (inTime(middle)) high = middle;
    else low = middle;
  }
  return fromCents(high);
}
