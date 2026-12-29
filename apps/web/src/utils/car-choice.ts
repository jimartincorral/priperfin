import { runLoan } from './mortgage';

/**
 * Keeping a car against replacing it in some month. Pure. As everywhere, a cost
 * is what is spent on it, the interest of its loan and the value it loses;
 * paying off a loan is not. So all of them are measured the same way, whatever
 * is paid when, and over the same months: those before it is replaced included.
 */

const round2 = (n: number) => Math.round(n * 100) / 100;

// ---- What a car is worth later on ----

/**
 * Per cent of its price by its years, from the table the Spanish tax office
 * uses for second-hand cars (Anexo IV of the yearly order on average prices).
 */
const BY_AGE = [100, 84, 67, 56, 47, 39, 34, 28, 24, 19, 17, 13, 10];

function percentAt(age: number): number {
  const last = BY_AGE.length - 1;
  if (age >= last) return BY_AGE[last];
  const year = Math.floor(age);
  return BY_AGE[year] + (BY_AGE[year + 1] - BY_AGE[year]) * (age - year);
}

/** What it is worth after so many months. */
export type Worth = (months: number) => number;

/** `worth` at `age` years, and from then on by the table. */
export const byAge = (worth: number, age: number): Worth =>
  (months) => (worth * percentAt(age + months / 12)) / percentAt(age);

/** Losing the same part of what is left every year. */
export const byPercent = (worth: number, loses: number): Worth =>
  (months) => worth * (1 - loses / 100) ** (months / 12);

/** Per cent a year the table comes to over those months. */
export function yearlyLoss(age: number, months: number): number {
  return (1 - (percentAt(age + months / 12) / percentAt(age)) ** (12 / months)) * 100;
}

// ---- The cars ----

export interface CarLoan {
  owed: number;
  /** Per cent a year. */
  rate: number;
  months: number;
  /** What the bank charges now, when that is known. */
  payment?: number;
  /** A larger last payment. */
  final?: number | null;
  /** 1: this month's payment was already made. */
  lag?: number;
}

export interface Car {
  /** Fuel or charging a year. */
  fuel: number;
  /** Insurance, garage, taxes and the rest, a year. */
  other: number;
  worth: Worth;
  loans: CarLoan[];
}

export interface Swap {
  /** Months from now. */
  month: number;
  car: Car;
  /** What of the price is not borrowed, plus `fees`, is paid on the day. */
  price: number;
  fees: number;
  /** What their own brings then; null: what it is worth. */
  sellFor: number | null;
  /** Handed back instead of paying the larger last payment. */
  handBack: boolean;
  /** Per cent of what is owed, for paying off their loan early. */
  earlyFee: number;
}

/** What happens on the day it is replaced. */
export interface SwapDay {
  /** What their own is worth, and what they get for it. */
  worth: number;
  get: number;
  /** Still owed on it: paid off, unless it is handed back. */
  owed: number;
  /** For paying it off early. */
  fee: number;
  borrowed: number;
  /** What has to be there on the day; below zero: what is left over. */
  needed: number;
  /** Selling below its worth, the fees, or what handing it back saves. */
  lost: number;
}

/** What a stretch of time costs. */
export interface Costs {
  fuel: number;
  other: number;
  interest: number;
  /** Of the value. */
  lost: number;
  /** On the day it is replaced. */
  atOnce: number;
  cost: number;
  /** What leaves the accounts, loan payments whole. */
  paid: number;
}

export interface Plan extends Costs {
  perMonth: number;
  years: Costs[];
  day: SwapDay | null;
  /**
   * What leaves the accounts in a month like the first one with that car, and
   * for how many months its loans are paid.
   */
  monthly: number;
  loanMonths: number;
  /** The larger last payment of its loan. */
  final: number | null;
  /** At the end. */
  worth: number;
  owed: number;
}

/** A loan as it goes on: what is owed and paid after so many months. */
function follow(loan: CarLoan) {
  const { lag = 0, rate } = loan;
  const run = loan.owed > 0 && loan.months > 0 ? runLoan(loan) : null;
  const owed = run ? [loan.owed, ...run.owed] : [0];
  const count = owed.length - 1;
  const made = (month: number) => Math.min(count, Math.max(0, month - lag));
  return {
    count,
    lag,
    owedAt: (month: number) => owed[made(month)],
    leftAt: (month: number) => count - made(month),
    /** In the month that starts then. */
    step(month: number) {
      const n = made(month);
      if (made(month + 1) === n) return { interest: 0, repaid: 0 };
      return { interest: round2((owed[n] * rate) / 1200), repaid: owed[n] - owed[n + 1] };
    },
  };
}

const total = <T>(list: T[], of: (item: T) => number) => list.reduce((sum, item) => sum + of(item), 0);

function onTheDay(own: Car, swap: Swap): SwapDay {
  const loans = own.loans.map(follow);
  const worth = own.worth(swap.month);
  const owed = total(loans, (l) => l.owedAt(swap.month));
  // With one payment left there is nothing early about it
  const early = total(loans.filter((l) => l.leftAt(swap.month) > 1), (l) => l.owedAt(swap.month));
  const fee = swap.handBack ? 0 : round2((early * swap.earlyFee) / 100);
  const get = swap.handBack ? 0 : swap.sellFor ?? worth;
  const borrowed = total(swap.car.loans, (l) => l.owed);
  const forOwn = swap.handBack ? 0 : get - owed - fee;
  return {
    worth: round2(worth),
    get: round2(get),
    owed: round2(owed),
    fee,
    borrowed,
    needed: round2(swap.price - borrowed + swap.fees - forOwn),
    lost: round2(worth - (swap.handBack ? owed : get) + fee + swap.fees),
  };
}

/** Their own for all those months or, with `swap`, until it is replaced. */
export function runPlan(own: Car, months: number, swap: Swap | null = null): Plan {
  const day = swap && onTheDay(own, swap);
  const from = swap ? swap.month : months;
  const [mine, others] = [own.loans.map(follow), (swap?.car.loans ?? []).map(follow)];

  const step = (month: number): Costs => {
    const swapped = month >= from;
    const [car, loans, at] = swapped ? [swap!.car, others, month - from] : [own, mine, month];
    const paid = loans.map((l) => l.step(at));
    const interest = total(paid, (p) => p.interest);
    const running = (car.fuel + car.other) / 12;
    // What it gains is no less of a cost, as everywhere
    const lost = Math.max(0, car.worth(at) - car.worth(at + 1));
    const atOnce = day && month === from ? day.lost : 0;
    return {
      fuel: car.fuel / 12,
      other: car.other / 12,
      interest,
      lost,
      atOnce,
      cost: running + interest + lost + atOnce,
      paid: running + interest + total(paid, (p) => p.repaid) + (day && month === from ? day.needed : 0),
    };
  };
  const add = (list: Costs[]): Costs => {
    const of = (key: keyof Costs) => round2(total(list, (c) => c[key]));
    return {
      fuel: of('fuel'), other: of('other'), interest: of('interest'), lost: of('lost'),
      atOnce: of('atOnce'), cost: of('cost'), paid: of('paid'),
    };
  };

  const steps = Array.from({ length: months }, (_, month) => step(month));
  const all = add(steps);
  const [car, loans, at] = swap ? [swap.car, others, months - from] : [own, mine, months];
  const first = loans.map((l) => l.step(l.lag));
  return {
    ...all,
    perMonth: months ? round2(all.cost / months) : 0,
    years: Array.from({ length: Math.ceil(months / 12) }, (_, i) => add(steps.slice(i * 12, (i + 1) * 12))),
    day,
    monthly: round2((car.fuel + car.other) / 12 + total(first, (p) => p.interest + p.repaid)),
    loanMonths: Math.max(0, ...loans.map((l) => l.count)),
    final: car.loans.find((l) => l.final && l.owed > 0)?.final ?? null,
    worth: round2(car.worth(at)),
    owed: round2(total(loans, (l) => l.owedAt(at))),
  };
}

/**
 * From which year on the second plan has cost less than the first, and keeps
 * doing so; null: not within the years they run.
 */
export function cheaperFrom(first: Plan, second: Plan): number | null {
  let [a, b] = [0, 0];
  let from: number | null = null;
  first.years.forEach((year, i) => {
    a += year.cost;
    b += second.years[i].cost;
    // Less than a euro is rounding
    if (b < a - 1) from ??= i + 1;
    else from = null;
  });
  return from;
}
