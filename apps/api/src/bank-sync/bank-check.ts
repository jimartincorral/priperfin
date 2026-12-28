/**
 * Whether an account agrees with its bank. Pure functions: no database, no
 * clock.
 *
 * The bank's balance is kept once a day (see BankBalance). Each figure is
 * compared with what the transactions, as they are now, add up to around that
 * day, so a fix shows at once and "since when" points at the date of what is
 * wrong rather than at when it was changed.
 *
 * The two never line up to the day: a closing balance can be yesterday's or
 * last Friday's, and a card payment is filed under an earlier or later date
 * than the bank books it. So a figure agrees when it equals the balance at the
 * end of any day close by, and a difference only counts once the same amount
 * shows up on two days. What is left out of step for a day never does.
 */
import {
  AccountLedger,
  addDays,
  Day,
  fromCents,
  LedgerStart,
  toCents,
} from '../monthly-balances/ledger';

/** Around a figure's day, nearest first. Mostly back: banks run behind. */
const DAYS_AROUND = [0, -1, 1, -2, 2, -3, -4];
/** A difference counts while it is in one of this many latest figures. */
const RECENT = 4;
/** What was typed in may take the bank this long to list. */
const WAIT_DAYS = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface BankFigure {
  day: Day;
  asOf: Day;
  amount: number;
  booked: boolean;
}

export interface CheckTransaction {
  id: string;
  day: Day;
  amount: number;
  description: string;
  pending: boolean;
  /** The day the bank booked it, when it said. */
  bookedOn: Day | null;
  /** Typed in, and not matched with anything from the bank or a file. */
  byHand: boolean;
}

/** What an account's transactions add up to. */
export interface Books {
  ledger: AccountLedger;
  /** The same, by the day the bank booked each: how it gets to its figure. */
  booked: AccountLedger;
  /** Only the ones typed in, added up from zero. */
  byHand: AccountLedger;
}

export function booksFor(
  account: { type: string; initialBalance: number },
  monthly: Array<{ month: string; balance: number }>,
  transactions: CheckTransaction[],
): Books {
  // What belongs before a month's starting balance stays there, even when it
  // was booked after.
  const starts = monthly.map((m) => `${m.month}-01`);
  const bankDay = (t: CheckTransaction) =>
    !t.bookedOn || starts.some((s) => t.day < s && s <= t.bookedOn!)
      ? t.day
      : t.bookedOn;
  return {
    ledger: new AccountLedger(account, monthly, transactions),
    booked: new AccountLedger(
      account,
      monthly,
      transactions.map((t) => ({ ...t, day: bankDay(t) })),
    ),
    byHand: new AccountLedger(
      { type: 'DEBIT', initialBalance: 0 },
      [],
      transactions.filter((t) => t.byHand),
    ),
  };
}

export type BalanceState =
  /** Agrees with the bank. */
  | 'MATCH'
  /** The same difference on two days. */
  | 'OFF'
  /** Off by an amount the user said to leave. */
  | 'IGNORED'
  /** Different, but only seen once so far. */
  | 'CHECKING'
  /** Nothing to compare: no figure yet, or a card the bank words its own way. */
  | 'UNKNOWN';

export interface Comparison {
  state: BalanceState;
  /** The bank's figure minus ours, in money: negative when the bank has less. */
  difference: number;
  /** The bank's figure in money (what is owed on a card is negative). */
  bank: number | null;
  asOf: Day | null;
  /** False when the bank only says what can be spent, overdraft and all. */
  booked: boolean;
  /** The last day the two agreed, if they ever did. */
  lastMatch: Day | null;
  /** The first day with this difference. */
  since: Day | null;
  /** It is there in every figure, back to the first. */
  always: boolean;
}

/**
 * What a figure differs by from the balance on each day around it. With
 * `waiting`, also when leaving out what was typed in just before it, which the
 * bank may not have known about yet.
 */
function differences(
  figure: BankFigure,
  sign: 1 | -1,
  books: Books,
  waiting = true,
): number[] {
  const bank = sign * toCents(figure.amount);
  const settled = books.byHand.at(addDays(figure.asOf, -WAIT_DAYS));
  const found = new Set<number>();
  // By the bank's own days first: those are exact when it gives them.
  for (const ledger of figure.booked
    ? [books.booked, books.ledger]
    : [books.ledger]) {
    for (const n of DAYS_AROUND) {
      const day = addDays(figure.asOf, n);
      const difference = bank - ledger.at(day, figure.booked);
      found.add(difference);
      if (waiting) found.add(difference + books.byHand.at(day) - settled);
    }
  }
  return [...found];
}

/**
 * How the bank signs a card's balance, told by which way it has agreed before.
 * Null when it never has: it may be reporting what is left to spend, which
 * cannot be compared.
 */
function cardSign(figures: BankFigure[], books: Books): 1 | -1 | null {
  const agreed = (sign: 1 | -1) =>
    figures.filter(
      (f) => toCents(f.amount) !== 0 && differences(f, sign, books).includes(0),
    ).length;
  const plus = agreed(1);
  const minus = agreed(-1);
  if (!plus && !minus) return null;
  return plus >= minus ? 1 : -1;
}

export function compare(
  account: {
    type: string;
    ignored: number | null;
    /** Whether a starting balance was ever given. */
    hasStart: boolean;
  },
  bankFigures: BankFigure[],
  books: Books,
): Comparison {
  const none: Comparison = {
    state: 'UNKNOWN',
    difference: 0,
    bank: null,
    asOf: null,
    booked: true,
    lastMatch: null,
    since: null,
    always: false,
  };
  const figures = [...bankFigures].sort((a, b) => a.day.localeCompare(b.day));
  const last = figures[figures.length - 1];
  if (!last) return none;

  const sign = account.type === 'CREDIT' ? cardSign(figures, books) : 1;
  if (sign === null) {
    const { amount, asOf, booked } = last;
    return { ...none, bank: amount, asOf, booked };
  }

  const sets = figures.map((f) => differences(f, sign, books));
  const matched = sets.map((s) => s.includes(0)).lastIndexOf(true);
  // To the user they agreed only while nothing was left out.
  const strict = figures.map((f) => differences(f, sign, books, false));
  const agreed = strict
    .slice(0, matched + 1)
    .map((s) => s.includes(0))
    .lastIndexOf(true);
  const lastMatch = agreed >= 0 ? agreed : matched;
  const seen = {
    bank: fromCents(sign * toCents(last.amount)),
    asOf: last.asOf,
    booked: last.booked,
    lastMatch: lastMatch >= 0 ? figures[lastMatch].asOf : null,
  };
  if (matched === figures.length - 1) {
    return { ...none, ...seen, state: 'MATCH' };
  }

  // The one that holds for longest: payments booked late make others come up
  // for a few days at a time.
  const off = sets.slice(matched + 1);
  const latest = off[off.length - 1];
  const times = (d: number) => off.filter((s) => s.includes(d)).length;
  // Nearest day first, so of two seen as often the more likely one is kept.
  let found = latest[0];
  for (const d of new Set(off.slice(-RECENT).reverse().flat())) {
    if (times(d) > times(found)) found = d;
  }

  // An account linked without ever saying what was in it is off by just that,
  // and there is nothing to wait for.
  const neverStarted =
    matched < 0 && account.type !== 'CREDIT' && !account.hasStart;
  let first = strict.findIndex((s, i) => i > lastMatch && s.includes(found));
  if (first < 0) first = matched + 1 + off.findIndex((s) => s.includes(found));
  const difference = fromCents(found);
  const sure = times(found) >= 2 || neverStarted;
  return {
    ...seen,
    difference,
    since: figures[first].asOf,
    always: matched < 0 && first === 0,
    state: !sure
      ? 'CHECKING'
      : account.ignored !== null && toCents(account.ignored) === found
        ? 'IGNORED'
        : 'OFF',
  };
}

/** Something that would make up the difference exactly, unless said not to. */
export type Cause =
  /** The balance it starts from is wrong, or was never given. */
  | {
      kind: 'start';
      month: string | null;
      current: number;
      corrected: number;
    }
  /** In twice. The first one listed is the one to doubt. */
  | { kind: 'duplicate'; transactions: CheckTransaction[] }
  /** Typed in, and the bank does not have it. */
  | { kind: 'by_hand'; transactions: CheckTransaction[] }
  /** Recorded under another account, or none. */
  | {
      kind: 'elsewhere';
      transactions: Array<CheckTransaction & { accountName: string | null }>;
    }
  /** Typed in and unknown to the bank, but not adding up to the difference. */
  | { kind: 'by_hand_other'; transactions: CheckTransaction[] };

const MAX_CAUSES = 3;
const MAX_LISTED = 5;

/** The days in which whatever is wrong should be. Null: any day at all. */
export function searchWindow(c: Comparison): { from: Day; to: Day } | null {
  if (!c.lastMatch || !c.since) return null;
  return { from: addDays(c.lastMatch, -7), to: addDays(c.since, 4) };
}

export function explain(
  comparison: Comparison,
  account: { type: string },
  ledger: AccountLedger,
  transactions: CheckTransaction[],
  elsewhere: Array<CheckTransaction & { accountName: string | null }>,
  similar: (a: string, b: string) => boolean,
): Cause[] {
  const { asOf, since, lastMatch } = comparison;
  if (!asOf || !since) return [];
  const difference = toCents(comparison.difference);
  // What there is too much of here: taking it out settles the difference.
  const extra = -difference;
  const window = searchWindow(comparison);
  const near = (t: CheckTransaction) =>
    !window || (t.day >= window.from && t.day <= window.to);
  const inWindow = transactions.filter(near);
  const causes: Cause[] = [];

  const start = startCause(comparison, account, ledger);
  if (start) causes.push(start);

  const isExtra = (t: CheckTransaction) => toCents(t.amount) === extra;
  const suspects = inWindow.filter(isExtra);
  const daysApart = (a: CheckTransaction, b: CheckTransaction) =>
    Math.abs(Date.parse(a.day) - Date.parse(b.day)) / DAY_MS;
  for (const t of suspects) {
    const twin = transactions.find(
      (o) =>
        o.id !== t.id &&
        isExtra(o) &&
        daysApart(o, t) <= 4 &&
        (o.byHand !== t.byHand || similar(o.description, t.description)),
    );
    if (!twin) continue;
    causes.push({
      kind: 'duplicate',
      transactions: twin.byHand && !t.byHand ? [twin, t] : [t, twin],
    });
    break;
  }

  // Anything typed in that the bank listed was matched with it since.
  const settled = addDays(asOf, -WAIT_DAYS);
  const byHand = inWindow.filter((t) => t.byHand && t.day <= settled);
  const told = new Set(
    causes
      .flatMap((c) => ('transactions' in c ? c.transactions : []))
      .map((t) => t.id),
  );
  const alone = byHand.find((t) => isExtra(t) && !told.has(t.id));
  const total = byHand.reduce((sum, t) => sum + toCents(t.amount), 0);
  const unexplained = byHand.filter((t) => !told.has(t.id));
  if (alone) {
    causes.push({ kind: 'by_hand', transactions: [alone] });
  } else if (byHand.length > 1 && total === extra) {
    causes.push({ kind: 'by_hand', transactions: byHand });
  }

  const missing = elsewhere.filter(
    (t) => toCents(t.amount) === difference && near(t),
  );
  if (missing.length) {
    causes.push({
      kind: 'elsewhere',
      transactions: missing.slice(0, MAX_LISTED),
    });
  }

  if (
    !causes.length &&
    lastMatch &&
    unexplained.length &&
    unexplained.length <= MAX_LISTED
  ) {
    causes.push({ kind: 'by_hand_other', transactions: unexplained });
  }
  return causes.slice(0, MAX_CAUSES);
}

/**
 * The starting balance in force, when it is what is wrong: the account has
 * been off by the same amount for as long as there are figures, or it went off
 * when a month was given a starting balance that the month before does not end
 * with.
 */
function startCause(
  c: Comparison,
  account: { type: string },
  ledger: AccountLedger,
): Cause | null {
  if (!c.asOf || !c.since) return null;
  const start = ledger.startFor(c.asOf);
  const money = account.type === 'CREDIT' ? -1 : 1;
  const difference = toCents(c.difference);
  const cause: Cause = {
    kind: 'start',
    month: start.month,
    current: start.balance,
    corrected: correctedStart(start, c.difference, account.type),
  };
  if (c.always) return cause;
  if (!start.month || !c.lastMatch) return null;
  const firstDay = `${start.month}-01`;
  if (firstDay <= c.lastMatch || firstDay > addDays(c.since, 4)) return null;
  const jump =
    money * toCents(start.balance) - ledger.at(addDays(firstDay, -1));
  return jump === -difference ? cause : null;
}

/** The starting balance that settles `difference`, in the account's terms. */
export function correctedStart(
  start: LedgerStart,
  difference: number,
  type: string,
): number {
  const change = toCents(difference) * (type === 'CREDIT' ? -1 : 1);
  return fromCents(toCents(start.balance) + change);
}
