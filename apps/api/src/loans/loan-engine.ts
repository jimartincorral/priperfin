/**
 * A loan with a monthly payment that stays the same until something changes
 * (French amortisation, as in HipoCalc, the mortgage calculator it comes from): what is
 * owed on a day, how much of each payment is interest, and when it ends.
 *
 * Pure; LoansService loads what it needs. Works in whole cents and rounds each
 * month, as a bank does.
 */
import {
  addDays,
  fromCents,
  toCents,
  type Day,
} from '../monthly-balances/ledger';
import { wording, words } from '../investments/investment-engine';
import { remember } from '../remember';

export type LoanChangeFacts = { day: Day } & (
  | { kind: 'RATE'; rate: number }
  | { kind: 'EXTRA'; amount: number; shorter: boolean }
  | { kind: 'BALANCE'; amount: number; months: number | null }
);

export interface LoanPayment {
  id: string;
  day: Day;
  /** What was paid, as a positive figure. */
  amount: number;
  /**
   * What the user said an early repayment changed: the loan ends SOONER, or the
   * payment is LOWER. NO: it is not one. Null: they have not said.
   */
  answer?: 'SOONER' | 'LOWER' | 'NO' | null;
  /** What its text says it is, when it does. */
  says?: 'early' | 'charge' | null;
}

export interface LoanFacts {
  /** Owed one month before the first payment. */
  amount: number;
  firstPayment: Day;
  months: number;
  /** Per cent a year. */
  rate: number;
  /**
   * What the last of those payments is, when it is a larger one, as is common
   * for cars. The others are lower for it.
   */
  finalPayment?: number | null;
  reviewMonths: number | null;
  firstReview: Day | null;
  changes: LoanChangeFacts[];
  payments: LoanPayment[];
}

/** One monthly payment. In cents. */
export interface Instalment {
  due: Day;
  amount: number;
  interest: number;
  principal: number;
  /** Owed after it. */
  owed: number;
}

/** Longer than any loan; keeps a wrong figure from looping for ever. */
const MAX_MONTHS = 1200;
/** How far from its day a payment can be and still be that month's. */
const NEAR_DAYS = 20;
/** How far a payment made late can be. */
const FAR_DAYS = 62;

const time = remember((day) => Date.parse(`${day}T00:00:00.000Z`));
export const daysBetween = (from: Day, to: Day) =>
  Math.round((time(to) - time(from)) / 86_400_000);

/** The same day `months` later, or the last one of a shorter month. */
export function addMonths(day: Day, months: number): Day {
  const [year, month, date] = day.split('-').map(Number);
  const last = new Date(Date.UTC(year, month + months, 0));
  last.setUTCDate(Math.min(date, last.getUTCDate()));
  return last.toISOString().slice(0, 10);
}

const monthly = (rate: number) => rate / 100 / 12;

/**
 * The payment that clears `owed` in `months`, the last one being `final` when
 * there is one. In cents; `r` is monthly.
 */
function instalmentFor(
  owed: number,
  r: number,
  months: number,
  final = 0,
): number {
  if (months <= 0) return owed;
  if (final && months > 1) {
    // Never more than is owed: the others at least pay the interest.
    const last = Math.min(final, owed);
    if (r === 0) return Math.round((owed - last) / (months - 1));
    const growth = Math.pow(1 + r, months - 1);
    const rest = owed - last / (growth * (1 + r));
    return Math.round((rest * r * growth) / (growth - 1));
  }
  if (r === 0) return Math.round(owed / months);
  const growth = Math.pow(1 + r, months);
  return Math.round((owed * r * growth) / (growth - 1));
}

/** How many payments of `amount`, and a last one of `final`, clear `owed`. */
function monthsFor(owed: number, r: number, amount: number, final = 0): number {
  // What is left for the last one to clear, before its interest
  const rest = final / (1 + r);
  if (owed <= rest) return 1;
  // It only pays the interest: never
  if (amount <= owed * r) return Infinity;
  const months =
    r === 0
      ? (owed - rest) / amount
      : Math.log((amount - rest * r) / (amount - owed * r)) / Math.log(1 + r);
  // A few cents over would otherwise add a payment of a few cents.
  return Math.max(1, Math.ceil(months - 0.005)) + (final ? 1 : 0);
}

/** When the debt starts: the day interest runs from. */
export const startOf = (facts: Pick<LoanFacts, 'firstPayment'>): Day =>
  addMonths(facts.firstPayment, -1);

/** Money repaid early. In cents. */
interface Extra {
  day: Day;
  amount: number;
  /** Null: it was typed in, and `change` is what was. */
  payment: string | null;
  change: LoanChangeFacts | null;
}

interface Run {
  instalments: Instalment[];
  extras: Extra[];
  /** What the bank's own figures corrected. */
  corrections: Array<{ day: Day; delta: number }>;
}

/**
 * Works out every payment. `early` says which of the loan's payments are early
 * repayments, and whether each brought the end nearer.
 */
function run(facts: LoanFacts, early: Map<string, boolean>): Run {
  const out: Run = { instalments: [], extras: [], corrections: [] };
  type Step = LoanChangeFacts & { payment?: string };
  const steps: Step[] = [
    ...facts.changes,
    ...facts.payments
      .filter((p) => early.has(p.id))
      .map(({ id, day, amount }) => ({
        kind: 'EXTRA' as const,
        day,
        amount,
        shorter: early.get(id)!,
        payment: id,
      })),
  ].sort((a, b) => a.day.localeCompare(b.day));
  let next = 0;
  let owed = toCents(facts.amount);
  let left = facts.months;
  let r = monthly(facts.rate);
  const final = toCents(facts.finalPayment ?? 0);
  let amount = instalmentFor(owed, r, left, final);

  const apply = (step: Step, day: Day) => {
    switch (step.kind) {
      case 'RATE':
        r = monthly(step.rate);
        break;
      case 'EXTRA': {
        const repaid = Math.min(owed, toCents(step.amount));
        owed -= repaid;
        out.extras.push({
          day,
          amount: repaid,
          payment: step.payment ?? null,
          change: step.payment ? null : step,
        });
        if (step.shorter && owed > 0) {
          left = Math.min(left, monthsFor(owed, r, amount, final));
          return;
        }
        break;
      }
      case 'BALANCE': {
        const said = toCents(step.amount);
        out.corrections.push({ day, delta: said - owed });
        owed = said;
        if (step.months) left = step.months;
        break;
      }
    }
    amount = instalmentFor(owed, r, left, final);
  };

  let from = startOf(facts);
  for (let n = 0; owed > 0 && n < MAX_MONTHS; n++) {
    const due = addMonths(facts.firstPayment, n);
    const span = daysBetween(from, due);
    // Interest runs by the day only in a month in which something changed.
    let interest = 0;
    let at = from;
    // What happens on the day of a payment happens after it.
    for (; next < steps.length && steps[next].day < due; next++) {
      const day = steps[next].day > from ? steps[next].day : from;
      interest += (owed * r * daysBetween(at, day)) / span;
      at = day;
      apply(steps[next], day);
    }
    if (owed <= 0) break;
    interest = Math.round(interest + (owed * r * daysBetween(at, due)) / span);
    const principal =
      left <= 1 ? owed : Math.min(owed, Math.max(0, amount - interest));
    owed -= principal;
    left -= 1;
    out.instalments.push({
      due,
      amount: interest + principal,
      interest,
      principal,
      owed,
    });
    from = due;
  }
  return out;
}

/** What a loan comes to after an early repayment. In cents. */
export interface Way {
  /** The next payment. */
  amount: number;
  endsOn: Day;
}

export interface Ways {
  /** The payment goes down and the end stays. */
  lower: Way;
  /** The end comes nearer and the payment stays. */
  sooner: Way;
  /** What the payments since then say it was: true for sooner. Null: nothing. */
  guess: boolean | null;
}

/** One that was paid, or typed in. */
type Repayment = LoanPayment | Extract<LoanChangeFacts, { kind: 'EXTRA' }>;

export class LoanHistory {
  readonly start: Day;
  readonly instalments: Instalment[];
  /** What was repaid early. In cents. */
  readonly extras: Extra[];
  /** What each linked payment was, by its id. */
  readonly shares: Map<string, PaymentShare>;
  /** Early repayments that were typed in and whose payment is not here. */
  readonly unpaid: Extra[];
  /** The payments that are early repayments; true: the end came nearer. */
  private readonly early = new Map<string, boolean>();
  /** The payments that are early repayments the user typed in as well. */
  private readonly typed = new Map<string, LoanChangeFacts>();
  /** Everything that moved the debt, in order. */
  private readonly moves: Array<{ day: Day; delta: number }>;

  get changes() {
    return this.facts.changes;
  }

  get payments() {
    return this.facts.payments;
  }

  constructor(private readonly facts: LoanFacts) {
    this.start = startOf(facts);
    const payments = [...facts.payments].sort((a, b) =>
      a.day.localeCompare(b.day),
    );
    // One that was typed in as well counts once, as it was typed in.
    const { typed } = this;
    const match = (p: LoanPayment, within: number) => {
      const change = matchExtra(
        facts.changes.filter((c) => c.kind === 'EXTRA'),
        p,
        new Set(typed.values()),
        within,
      );
      if (change) typed.set(p.id, change);
      return !!change;
    };
    for (const p of payments) {
      if (p.answer !== 'NO') match(p, 0);
      if (typed.has(p.id) || !p.answer || p.answer === 'NO') continue;
      if (p.day >= this.start) this.early.set(p.id, p.answer === 'SOONER');
    }

    // One at a time and the oldest first: each changes the payments after it.
    let now = run(facts, this.early);
    let shares = sharePayments(now, payments, typed);
    for (;;) {
      const found = payments.find(
        (p) =>
          shares.get(p.id)!.kind === 'unknown' &&
          !this.early.has(p.id) &&
          !typed.has(p.id) &&
          p.answer !== 'NO' &&
          p.day >= this.start &&
          owedBefore(now, facts, p.day) > 0 &&
          (match(p, 0.05) || looksEarly(p, now.instalments)),
      );
      if (!found) break;
      if (!typed.has(found.id)) {
        this.early.set(found.id, this.guess(found) ?? true);
        now = run(facts, this.early);
      }
      shares = sharePayments(now, payments, typed);
    }
    this.instalments = now.instalments;
    this.extras = now.extras;
    this.shares = shares;
    const paid = new Set(typed.values());
    this.unpaid = now.extras.filter((e) => e.change && !paid.has(e.change));

    // The debt goes down the day the money left, when that is known, so net
    // worth does not jump for the days in between.
    const paidOn = new Map<Instalment, Day>();
    for (const payment of facts.payments) {
      const row = this.shares.get(payment.id)?.instalment;
      if (row) paidOn.set(row, payment.day);
    }
    this.moves = [
      { day: this.start, delta: toCents(facts.amount) },
      ...this.instalments.map((row) => ({
        day: paidOn.get(row) ?? row.due,
        delta: -row.principal,
      })),
      ...this.extras.map((e) => ({ day: e.day, delta: -e.amount })),
      ...now.corrections,
    ].sort((a, b) => a.day.localeCompare(b.day));
  }

  /** The monthly payments with an early repayment one way or the other. */
  private as(one: Repayment, shorter: boolean): Instalment[] {
    const { facts } = this;
    if ('kind' in one) {
      const changes = facts.changes.map((c) =>
        c === one ? { ...one, shorter } : c,
      );
      return run({ ...facts, changes }, this.early).instalments;
    }
    const known = facts.payments.some((p) => p.id === one.id);
    return run(
      known ? facts : { ...facts, payments: [...facts.payments, one] },
      new Map(this.early).set(one.id, shorter),
    ).instalments;
  }

  /**
   * What an early repayment changed, going by the payments since then, as far
   * as nothing else came between that is not known.
   */
  private guess(one: Repayment): boolean | null {
    const rows = [this.as(one, true), this.as(one, false)];
    const errors = [0, 0];
    let count = 0;
    const later = this.facts.payments
      .filter((p) => p.day > one.day && p !== one)
      .sort((a, b) => a.day.localeCompare(b.day));
    for (const p of later) {
      if (count === 12) break;
      if (this.typed.has(p.id)) continue;
      if (this.early.has(p.id)) {
        if (p.answer) continue;
        break;
      }
      const off = rows.map((r) =>
        Math.min(
          ...fits(r, p, NEAR_DAYS)
            .filter(({ slot }) => slot.part === 'payment')
            .map((fit) => fit.off),
        ),
      );
      if (Math.min(...off) > 0.05) break;
      off.forEach((o, i) => (errors[i] += Math.min(o, 1)));
      count += 1;
    }
    if (!count || Math.abs(errors[0] - errors[1]) / count < 0.005) return null;
    return errors[0] < errors[1];
  }

  /**
   * What an early repayment changes, each way it can go; null when it pays the
   * loan off, or belongs to no day of it.
   */
  ways(one: Repayment): Ways | null {
    if (one.day < this.start) return null;
    const way = (shorter: boolean): Way | null => {
      const rows = this.as(one, shorter);
      const next = rows.find((row) => row.due > one.day);
      return next ? { amount: next.amount, endsOn: rows.at(-1)!.due } : null;
    };
    const [lower, sooner] = [way(false), way(true)];
    return lower && sooner ? { lower, sooner, guess: this.guess(one) } : null;
  }

  /** It counts as an early repayment that was not typed in. */
  isEarly(id: string): boolean {
    return this.early.has(id) && this.shares.get(id)?.kind === 'extra';
  }

  /**
   * Whether the user has to be asked about a payment in it: an early repayment
   * that nobody said the effect of, or one that belongs to no month.
   */
  unclear(payment: LoanPayment): boolean {
    if (payment.answer) return false;
    if (this.isEarly(payment.id)) return true;
    return (
      this.shares.get(payment.id)?.kind === 'unknown' &&
      payment.says !== 'charge' &&
      this.owed(addDays(payment.day, -1)) > 0
    );
  }

  /** Owed at the end of `day`, in cents. Nothing before it starts. */
  owed(day: Day): number {
    let owed = 0;
    for (const move of this.moves) {
      if (move.day > day) break;
      owed += move.delta;
    }
    return Math.max(0, owed);
  }

  /** The rate on `day`, per cent a year. */
  rate(day: Day): number {
    let { rate } = this.facts;
    let since = '';
    for (const change of this.facts.changes) {
      if (change.kind === 'RATE' && change.day <= day && change.day >= since) {
        since = change.day;
        rate = change.rate;
      }
    }
    return rate;
  }

  /**
   * The next review of a variable rate that has no new rate yet, or null. One
   * typed in up to a month before the review counts for it.
   */
  nextReview(day: Day): Day | null {
    const { firstReview, reviewMonths, changes } = this.facts;
    const last = this.instalments.at(-1)?.due;
    if (!firstReview || !reviewMonths || !last) return null;
    const known = changes
      .filter((c) => c.kind === 'RATE')
      .map((c) => c.day)
      .sort()
      .at(-1);
    let review = firstReview;
    for (let n = 1; known && addDays(known, 31) >= review; n++) {
      review = addMonths(firstReview, n * reviewMonths);
    }
    // Reviews from before the loan was kept here need no answer: only the
    // last one that came before today, or the next one, is asked for.
    for (let n = 1; ; n++) {
      const later = addMonths(review, reviewMonths);
      if (later > day || n > MAX_MONTHS) break;
      review = later;
    }
    return review < last ? review : null;
  }
}

export interface PaymentShare {
  /** How much of the payment was interest, and so is spending. In cents. */
  interest: number;
  /** How much of it paid off the debt. In cents. */
  debt: number;
  kind: 'payment' | 'interest' | 'principal' | 'extra' | 'unknown';
  instalment: Instalment | null;
}

type Part = 'payment' | 'interest' | 'principal';
interface Slot {
  row: Instalment;
  part: Part;
  amount: number;
}

/** The slots near a day, each with how badly the payment fits it. */
function fits(
  rows: Instalment[],
  payment: { day: Day; amount: number },
  within: number,
) {
  const cents = toCents(payment.amount);
  // One a month, so those around the day are known without going through all
  const month = (day: Day) =>
    Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7));
  const at = rows.length ? month(payment.day) - month(rows[0].due) : 0;
  const reach = Math.ceil(within / 28);
  return rows
    .slice(Math.max(0, at - reach), Math.max(0, at + reach + 1))
    .flatMap((row) => {
      const late = daysBetween(row.due, payment.day);
      // Nobody pays a month's payment weeks before its day.
      if (late > within || late < -Math.min(within, NEAR_DAYS)) return [];
      const days = Math.abs(late);
      const parts: Array<[Part, number]> = [
        ['payment', row.amount],
        ['interest', row.interest],
        ['principal', row.principal],
      ];
      return parts
        .filter(([, amount]) => amount > 0)
        .map(([part, amount]) => {
          const off = Math.abs(cents - amount) / amount;
          return {
            slot: { row, part, amount },
            days,
            off,
            cost: days + 100 * off,
          };
        });
    });
}

/** Which slots of a month are still open. */
class Taken {
  private readonly slots = new Set<string>();
  private key = (row: Instalment, part: Part) => `${row.due}|${part}`;

  has({ row, part }: Slot): boolean {
    const any = (parts: Part[]) =>
      parts.some((p) => this.slots.has(this.key(row, p)));
    return part === 'payment'
      ? any(['payment', 'interest', 'principal'])
      : any(['payment', part]);
  }

  add({ row, part }: Slot) {
    this.slots.add(this.key(row, part));
  }
}

/** An early repayment near a payment, the nearest in amount. */
function matchExtra<E extends { day: Day; amount?: number }>(
  extras: E[],
  payment: { day: Day; amount: number },
  used: Set<unknown>,
  /** How far off the amount can be: a bank may take its fee with it. */
  within = 0,
): E | undefined {
  const off = (e: E) => Math.abs(toCents(e.amount!) - toCents(payment.amount));
  return extras
    .filter(
      (e) =>
        !used.has(e) &&
        off(e) <= Math.max(1, toCents(payment.amount) * within) &&
        Math.abs(daysBetween(e.day, payment.day)) <= 10,
    )
    .sort((a, b) => off(a) - off(b))[0];
}

/** What a month's payment was around a day. In cents. */
function usual(rows: Instalment[], day: Day): number {
  const next = rows.findIndex((row) => row.due >= day);
  // The last one can be a small rest, or far more than the others.
  const last = Math.max(0, rows.length - 2);
  const at = next < 0 ? last : Math.min(next, last);
  return Math.max(rows[at]?.amount ?? 0, rows[at - 1]?.amount ?? 0);
}

/** Far more than a month's payment. */
const isLarge = (payment: LoanPayment, rows: Instalment[]) =>
  toCents(payment.amount) > 1.5 * usual(rows, payment.day);

const looksEarly = (payment: LoanPayment, rows: Instalment[]) =>
  payment.says === 'early' ||
  (payment.says !== 'charge' && isLarge(payment, rows));

/**
 * Some banks call each month's payment, or the repayment in it, what others
 * call an early one. Then the day and the amount have to be right.
 */
const isMonths = ({ slot, off, days }: ReturnType<typeof fits>[number]) =>
  slot.part === 'principal'
    ? days <= 3 && off <= 0.1
    : slot.part === 'payment' && days <= 7 && off <= 0.03;

/** Owed going into a day by the schedule alone, in cents. */
function owedBefore(now: Run, facts: LoanFacts, day: Day): number {
  const before = <T>(list: T[], of: (item: T) => Day) =>
    list.filter((item) => of(item) < day);
  return (
    toCents(facts.amount) -
    before(now.instalments, (r) => r.due).reduce((t, r) => t + r.principal, 0) -
    before(now.extras, (e) => e.day).reduce((t, e) => t + e.amount, 0) +
    before(now.corrections, (c) => c.day).reduce((t, c) => t + c.delta, 0)
  );
}

/**
 * What each payment was: a month's payment, its interest or its repayment when
 * the bank charges them apart, or an early repayment.
 */
function sharePayments(
  { instalments: rows, extras }: Run,
  /** The oldest first. */
  payments: LoanPayment[],
  /** Those that are an early repayment the user typed in. */
  typed: Map<string, LoanChangeFacts>,
): Map<string, PaymentShare> {
  const shares = new Map<string, PaymentShare>();
  const taken = new Taken();
  const give = (payment: LoanPayment, slot: Slot) => {
    const cents = toCents(payment.amount);
    taken.add(slot);
    const interest =
      slot.part === 'principal'
        ? 0
        : slot.part === 'interest'
          ? cents
          : Math.min(cents, slot.row.interest);
    shares.set(payment.id, {
      interest,
      debt: cents - interest,
      kind: slot.part,
      instalment: slot.row,
    });
  };
  const open = (payment: LoanPayment, within: number) =>
    fits(rows, payment, within)
      .filter(({ slot }) => !taken.has(slot))
      .sort((a, b) => a.cost - b.cost);

  for (const payment of payments) {
    const change = typed.get(payment.id);
    const extra = extras.find(
      (e) =>
        e.payment === payment.id ||
        (change !== undefined && e.change === change),
    );
    if (!extra) continue;
    // What was paid on top of the debt is a fee, or interest up to that day.
    const cents = toCents(payment.amount);
    const debt = Math.min(cents, extra.amount);
    shares.set(payment.id, {
      interest: cents - debt,
      debt,
      kind: 'extra',
      instalment: null,
    });
  }
  // Those that are like a month's payment first, so that one that is not never
  // takes the month of one that is; and each month the one nearest to it.
  const rest = payments.filter((p) => !shares.has(p.id));
  const near = rest
    .filter((p) => p.says !== 'early')
    .flatMap((payment) =>
      fits(rows, payment, 10)
        .filter(({ off }) => off <= 0.25)
        .map((fit) => ({ ...fit, payment })),
    )
    .sort((a, b) => a.cost - b.cost);
  for (const { payment, slot } of near) {
    if (!shares.has(payment.id) && !taken.has(slot)) give(payment, slot);
  }
  for (const payment of rest.filter(
    (p) => p.says !== 'early' && !shares.has(p.id),
  )) {
    const best = open(payment, FAR_DAYS).find(({ off }) => off <= 0.25);
    if (best) give(payment, best.slot);
  }
  for (const payment of rest.filter((p) => p.says === 'early')) {
    const best = open(payment, NEAR_DAYS).find(isMonths);
    if (best) give(payment, best.slot);
  }
  for (const payment of rest.filter((p) => !shares.has(p.id))) {
    // Nothing like it: the month's payment with something else in it.
    const best =
      payment.says === 'early' || isLarge(payment, rows)
        ? undefined
        : open(payment, NEAR_DAYS).find(({ slot }) => slot.part === 'payment');
    if (best) {
      give(payment, best.slot);
      continue;
    }
    shares.set(payment.id, {
      interest: toCents(payment.amount),
      debt: 0,
      kind: 'unknown',
      instalment: null,
    });
  }
  return shares;
}

const EARLY =
  /\b(amort\w*|cancelacion|reembolso) (\w+ ){0,2}(parcial|anticipad)|\b(early|partial) repayment|\boverpayment|\bloan prepayment/;
const REPAYS = /\bamort(?!igua)/;
const FEE = /\b(comision|gastos?|fees?|seguros?|insurance)\b/;
const INTEREST = /\b(interes|intereses|interest)\b/;

/** What a payment's text says it is: a loan repaid early, or a cost of it. */
export const saysWhat = remember((text): 'early' | 'charge' | null => {
  const said = wording(text);
  if (FEE.test(said)) return 'charge';
  if (EARLY.test(said)) return 'early';
  if (INTEREST.test(said)) return 'charge';
  return REPAYS.test(said) ? 'early' : null;
});

export interface Candidate extends LoanPayment {
  text: string;
}

/**
 * Payments out of an account that look like ones on the loan. A name says a
 * lot, so it lets the amount be further off; without it, the amount has to be
 * right and the day near.
 */
export function likelyPayments(
  name: string,
  history: LoanHistory,
  linked: Array<LoanPayment & { text: string }>,
  candidates: Candidate[],
  today: Day,
): string[] {
  const known = new Set(linked.map((p) => wording(p.text)).filter(Boolean));
  const named = [...words(name)];
  const saysSo = (text: string) => {
    if (known.has(wording(text))) return true;
    const has = words(text);
    return named.some((w) => has.has(w));
  };

  const taken = new Taken();
  for (const share of history.shares.values()) {
    if (
      share.instalment &&
      share.kind !== 'extra' &&
      share.kind !== 'unknown'
    ) {
      taken.add({ row: share.instalment, part: share.kind, amount: 0 });
    }
  }
  const rows = history.instalments.filter((r) => r.due <= addDays(today, 7));
  const found = new Set<string>();

  // Early repayments the user typed in
  const typed = history.unpaid.map((e) => ({
    day: e.day,
    amount: fromCents(e.amount),
  }));
  const paid = new Set<unknown>();
  for (const c of candidates) {
    const extra = matchExtra(typed, c, paid, c.says === 'early' ? 0.05 : 0);
    if (extra) {
      paid.add(extra);
      found.add(c.id);
    }
  }

  const open = candidates
    .filter((c) => !found.has(c.id))
    .flatMap((candidate) => {
      const said = saysSo(candidate.text);
      const early = candidate.says === 'early';
      return fits(rows, candidate, said ? NEAR_DAYS : 7)
        .filter((fit) => !early || isMonths(fit))
        .filter(({ slot, off }) =>
          // A part on its own is a small sum that many payments could have.
          said ? off <= 0.25 : slot.part === 'payment' && off <= 0.01,
        )
        .map((fit) => ({
          ...fit,
          candidate,
          // One that says so itself comes before one that says early repayment.
          cost: fit.cost - (said ? 100 : 0) + (early ? 50 : 0),
        }));
    })
    .sort((a, b) => a.cost - b.cost);
  for (const { slot, candidate } of open) {
    if (found.has(candidate.id) || taken.has(slot)) continue;
    taken.add(slot);
    found.add(candidate.id);
  }

  // Interest and repayment as two charges on the same day, adding up to it
  const byDay = new Map<Day, Candidate[]>();
  for (const c of candidates) {
    if (found.has(c.id)) continue;
    byDay.set(c.day, [...(byDay.get(c.day) ?? []), c]);
  }
  for (const [day, sameDay] of byDay) {
    if (sameDay.length < 2) continue;
    const near = rows.filter((r) => Math.abs(daysBetween(r.due, day)) <= 7);
    for (const row of near) {
      const like = (amount: number) =>
        sameDay.find(
          (c) =>
            !found.has(c.id) &&
            Math.abs(toCents(c.amount) - amount) <= Math.max(2, amount * 0.03),
        );
      const whole: Slot = { row, part: 'payment', amount: row.amount };
      if (taken.has(whole)) continue;
      const interest = like(row.interest);
      const principal = like(row.principal);
      if (!interest || !principal || interest === principal) continue;
      const sum = toCents(interest.amount) + toCents(principal.amount);
      if (Math.abs(sum - row.amount) > row.amount * 0.01) continue;
      taken.add(whole);
      found.add(interest.id).add(principal.id);
    }
  }
  return candidates.filter((c) => found.has(c.id)).map((c) => c.id);
}

/**
 * Payments out of an account that look like early repayments of the loan: the
 * text says so, or it is far more than a month's payment and reads like one of
 * the loan's. `others` are the names of the other loans. Leave out those that
 * `likelyPayments` found.
 */
export function likelyRepayments(
  name: string,
  history: LoanHistory,
  linked: Array<{ text: string }>,
  candidates: Candidate[],
  others: string[],
  today: Day,
): string[] {
  const known = new Set(linked.map((p) => wording(p.text)).filter(Boolean));
  const names = (loan: string, text: string) => {
    const [wanted, has] = [[...words(loan)], words(text)];
    return wanted.length > 0 && wanted.every((w) => has.has(w));
  };
  return candidates
    .filter((c) => {
      const owed = history.owed(addDays(c.day, -1));
      if (c.day < history.start || c.day > today || owed <= 0) return false;
      // The last one can have a little interest in it.
      if (toCents(c.amount) > owed * 1.03) return false;
      const own = known.has(wording(c.text)) || names(name, c.text);
      if (!own && others.some((other) => names(other, c.text))) return false;
      return c.says === 'early' || (own && looksEarly(c, history.instalments));
    })
    .map((c) => c.id);
}

/** How a loan stands on a day, for the screen. */
export function loanStanding(history: LoanHistory, facts: LoanFacts, day: Day) {
  const owed = history.owed(day);
  const ahead = history.instalments.filter((r) => r.due > day);
  const behind = history.instalments.filter((r) => r.due <= day);
  const sum = (rows: Instalment[], of: 'interest' | 'principal') =>
    rows.reduce((total, r) => total + r[of], 0);
  const last = history.instalments.at(-1)?.due ?? null;
  const ended =
    history.extras.at(-1) && (!last || history.extras.at(-1)!.day > last)
      ? history.extras.at(-1)!.day
      : last;
  return {
    owed: fromCents(owed),
    rate: history.rate(day),
    /** The next payment; null when it is paid off. */
    next: ahead[0]
      ? {
          due: ahead[0].due,
          amount: fromCents(ahead[0].amount),
          interest: fromCents(ahead[0].interest),
          principal: fromCents(ahead[0].principal),
        }
      : null,
    /** What the last payment comes to. */
    lastAmount: fromCents(history.instalments.at(-1)?.amount ?? 0),
    paymentsLeft: ahead.length,
    endsOn: ended,
    interestPaid: fromCents(sum(behind, 'interest')),
    interestLeft: fromCents(sum(ahead, 'interest')),
    repaid: fromCents(Math.max(0, toCents(facts.amount) - owed)),
    nextReview: history.nextReview(day),
  };
}

/** Each calendar year: what was paid in it and what is owed at its end. */
export function loanYears(history: LoanHistory) {
  const years = new Map<
    string,
    { interest: number; principal: number; extra: number }
  >();
  const of = (day: Day) => {
    const year = day.slice(0, 4);
    const found = years.get(year) ?? { interest: 0, principal: 0, extra: 0 };
    years.set(year, found);
    return found;
  };
  for (const row of history.instalments) {
    const year = of(row.due);
    year.interest += row.interest;
    year.principal += row.principal;
  }
  for (const extra of history.extras) of(extra.day).extra += extra.amount;
  return [...years]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([year, y]) => ({
      year: Number(year),
      interest: fromCents(y.interest),
      principal: fromCents(y.principal),
      extra: fromCents(y.extra),
      owed: fromCents(history.owed(`${year}-12-31`)),
    }));
}
