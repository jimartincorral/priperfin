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
}

export interface LoanFacts {
  /** Owed one month before the first payment. */
  amount: number;
  firstPayment: Day;
  months: number;
  /** Per cent a year. */
  rate: number;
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

const time = (day: Day) => Date.parse(`${day}T00:00:00.000Z`);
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

/** The payment that clears `owed` in `months`. In cents; `r` is monthly. */
function instalmentFor(owed: number, r: number, months: number): number {
  if (months <= 0) return owed;
  if (r === 0) return Math.round(owed / months);
  const growth = Math.pow(1 + r, months);
  return Math.round((owed * r * growth) / (growth - 1));
}

/** How many payments of `amount` clear `owed`. */
function monthsFor(owed: number, r: number, amount: number): number {
  if (r === 0) return Math.ceil(owed / amount - 0.005);
  const months = -Math.log(1 - (owed * r) / amount) / Math.log(1 + r);
  // A few cents over would otherwise add a payment of a few cents.
  return Math.max(1, Math.ceil(months - 0.005));
}

/** When the debt starts: the day interest runs from. */
export const startOf = (facts: Pick<LoanFacts, 'firstPayment'>): Day =>
  addMonths(facts.firstPayment, -1);

export class LoanHistory {
  readonly start: Day;
  readonly instalments: Instalment[] = [];
  /** What was repaid early. In cents. */
  readonly extras: Array<{ day: Day; amount: number }> = [];
  /** What each linked payment was, by its id. */
  readonly shares: Map<string, PaymentShare>;
  /** Everything that moved the debt, in order. */
  private readonly moves: Array<{ day: Day; delta: number }>;

  constructor(private readonly facts: LoanFacts) {
    this.start = startOf(facts);
    const corrections = this.build();
    this.shares = sharePayments(this.instalments, this.extras, facts.payments);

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
      ...corrections,
    ].sort((a, b) => a.day.localeCompare(b.day));
  }

  /** Works out every payment; returns what the bank's own figures corrected. */
  private build(): Array<{ day: Day; delta: number }> {
    const { facts } = this;
    const corrections: Array<{ day: Day; delta: number }> = [];
    const changes = [...facts.changes].sort((a, b) =>
      a.day.localeCompare(b.day),
    );
    let next = 0;
    let owed = toCents(facts.amount);
    let left = facts.months;
    let r = monthly(facts.rate);
    let amount = instalmentFor(owed, r, left);

    const apply = (change: LoanChangeFacts, day: Day) => {
      switch (change.kind) {
        case 'RATE':
          r = monthly(change.rate);
          break;
        case 'EXTRA': {
          const repaid = Math.min(owed, toCents(change.amount));
          owed -= repaid;
          this.extras.push({ day, amount: repaid });
          if (change.shorter && owed > 0) {
            left = Math.min(left, monthsFor(owed, r, amount));
            return;
          }
          break;
        }
        case 'BALANCE': {
          const said = toCents(change.amount);
          corrections.push({ day, delta: said - owed });
          owed = said;
          if (change.months) left = change.months;
          break;
        }
      }
      amount = instalmentFor(owed, r, left);
    };

    let from = this.start;
    for (let n = 0; owed > 0 && n < MAX_MONTHS; n++) {
      const due = addMonths(facts.firstPayment, n);
      const span = daysBetween(from, due);
      // Interest runs by the day only in a month in which something changed.
      let interest = 0;
      let at = from;
      // What happens on the day of a payment happens after it.
      for (; next < changes.length && changes[next].day < due; next++) {
        const day = changes[next].day > from ? changes[next].day : from;
        interest += (owed * r * daysBetween(at, day)) / span;
        at = day;
        apply(changes[next], day);
      }
      if (owed <= 0) break;
      interest = Math.round(
        interest + (owed * r * daysBetween(at, due)) / span,
      );
      const principal =
        left <= 1 ? owed : Math.min(owed, Math.max(0, amount - interest));
      owed -= principal;
      left -= 1;
      this.instalments.push({
        due,
        amount: interest + principal,
        interest,
        principal,
        owed,
      });
      from = due;
    }
    return corrections;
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
  return rows.flatMap((row) => {
    const days = Math.abs(daysBetween(row.due, payment.day));
    if (days > within) return [];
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

const matchExtra = (
  extras: Array<{ day: Day; amount: number }>,
  payment: { day: Day; amount: number },
  used: Set<unknown>,
) =>
  extras.find(
    (e) =>
      !used.has(e) &&
      Math.abs(e.amount - toCents(payment.amount)) <= 1 &&
      Math.abs(daysBetween(e.day, payment.day)) <= 10,
  );

/**
 * What each payment was: a month's payment, its interest or its repayment when
 * the bank charges them apart, or an early repayment.
 */
function sharePayments(
  rows: Instalment[],
  extras: Array<{ day: Day; amount: number }>,
  payments: LoanPayment[],
): Map<string, PaymentShare> {
  const shares = new Map<string, PaymentShare>();
  const taken = new Taken();
  const used = new Set<unknown>();
  const ordered = [...payments].sort((a, b) => a.day.localeCompare(b.day));
  for (const payment of ordered) {
    const cents = toCents(payment.amount);
    const extra = matchExtra(extras, payment, used);
    if (extra) {
      used.add(extra);
      shares.set(payment.id, {
        interest: 0,
        debt: cents,
        kind: 'extra',
        instalment: null,
      });
      continue;
    }
    const open = fits(rows, payment, FAR_DAYS)
      .filter(({ slot }) => !taken.has(slot))
      .sort((a, b) => a.cost - b.cost);
    const best =
      open.find(({ off }) => off <= 0.25) ??
      // Nothing like it: the month's payment with something else in it.
      open.find(
        ({ slot, days }) => slot.part === 'payment' && days <= NEAR_DAYS,
      );
    if (!best) {
      shares.set(payment.id, {
        interest: cents,
        debt: 0,
        kind: 'unknown',
        instalment: null,
      });
      continue;
    }
    const { slot } = best;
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
  }
  return shares;
}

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
  const linkedExtras = new Set<unknown>();
  for (const p of linked) {
    const extra = matchExtra(history.extras, p, linkedExtras);
    if (extra) linkedExtras.add(extra);
  }
  for (const c of candidates) {
    const extra = matchExtra(history.extras, c, linkedExtras);
    if (extra) {
      linkedExtras.add(extra);
      found.add(c.id);
    }
  }

  const open = candidates
    .filter((c) => !found.has(c.id))
    .flatMap((candidate) => {
      const said = saysSo(candidate.text);
      return fits(rows, candidate, said ? NEAR_DAYS : 7)
        .filter(({ slot, off }) =>
          // A part on its own is a small sum that many payments could have.
          said ? off <= 0.25 : slot.part === 'payment' && off <= 0.01,
        )
        .map((fit) => ({
          ...fit,
          candidate,
          cost: fit.cost - (said ? 100 : 0),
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
