/**
 * An account's balance on any day, from its transactions held in memory. The
 * same rule as BalancesService.accountBalance (which asks the database for one
 * moment); use this one when many days are needed at once.
 *
 * Works in whole cents, so figures can be compared exactly.
 */

/** YYYY-MM-DD, which sorts and compares as text. */
export type Day = string;

export interface LedgerEntry {
  day: Day;
  amount: number;
  pending?: boolean;
}

/** A starting balance: a month's, or (month null) the account's initial one. */
export interface LedgerStart {
  month: string | null;
  balance: number;
}

export interface LedgerAccount {
  type: string;
  initialBalance: number;
}

export const toCents = (amount: number) => Math.round(amount * 100);
export const fromCents = (cents: number) => cents / 100;

export const addDays = (day: Day, days: number): Day => {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

export class AccountLedger {
  private readonly starts: Array<{ from: Day; cents: number; month: string }>;
  private readonly days: Day[] = [];
  /** Running totals: after the entries up to and including `days[i]`. */
  private readonly all: number[] = [];
  private readonly booked: number[] = [];
  /** A credit card's own figures are what is owed, so they count as minus. */
  private readonly sign: 1 | -1;

  constructor(
    private readonly account: LedgerAccount,
    monthly: Array<{ month: string; balance: number }>,
    entries: LedgerEntry[],
  ) {
    this.sign = account.type === 'CREDIT' ? -1 : 1;
    this.starts = [...monthly]
      .sort((a, b) => a.month.localeCompare(b.month))
      .map((m) => ({
        month: m.month,
        from: `${m.month}-01`,
        cents: toCents(m.balance),
      }));
    let all = 0;
    let booked = 0;
    for (const e of [...entries].sort((a, b) => a.day.localeCompare(b.day))) {
      const cents = toCents(e.amount);
      all += cents;
      if (!e.pending) booked += cents;
      if (this.days[this.days.length - 1] === e.day) {
        this.all[this.all.length - 1] = all;
        this.booked[this.booked.length - 1] = booked;
      } else {
        this.days.push(e.day);
        this.all.push(all);
        this.booked.push(booked);
      }
    }
  }

  /** The starting balance that counts on `day`. */
  startFor(day: Day): LedgerStart {
    const start = this.startOn(day);
    return start
      ? { month: start.month, balance: fromCents(start.cents) }
      : { month: null, balance: this.account.initialBalance };
  }

  /**
   * Cents held at the end of `day`; what is owed on a card is negative.
   * `bookedOnly` leaves out what the bank has not booked yet.
   */
  at(day: Day, bookedOnly = false): number {
    const totals = bookedOnly ? this.booked : this.all;
    const start = this.startOn(day);
    const before = start ? this.upTo(totals, addDays(start.from, -1)) : 0;
    const opening = start ? start.cents : toCents(this.account.initialBalance);
    return this.sign * opening + this.upTo(totals, day) - before;
  }

  /**
   * Like `at`, for looking back over years. Before the first starting balance
   * set for a month it works back from that one, rather than on from the
   * account's initial balance: the later figure is the one that was checked,
   * and a line over time must not jump where it was set.
   */
  over(day: Day): number {
    const first = this.starts[0];
    if (!first || day >= first.from) return this.at(day);
    const between =
      this.upTo(this.all, addDays(first.from, -1)) - this.upTo(this.all, day);
    return this.sign * first.cents - between;
  }

  private startOn(day: Day) {
    let found: (typeof this.starts)[number] | undefined;
    for (const start of this.starts) {
      if (start.from > day) break;
      found = start;
    }
    return found;
  }

  /** The running total at the end of `day`, by binary search. */
  private upTo(totals: number[], day: Day): number {
    let low = 0;
    let high = this.days.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (this.days[mid] <= day) low = mid + 1;
      else high = mid;
    }
    return low ? totals[low - 1] : 0;
  }
}
