/**
 * Recurring payments, worked out from the ledger. Pure functions: what the
 * user decided (a `Tracked` payment) and the transactions go in, and what was
 * paid, what is due and what looks like a new recurring payment comes out.
 * Nothing derived is stored, so an import, a sync, an edit or a deletion can
 * never leave it out of date.
 *
 * All dates are UTC midnights, as transaction dates are stored. Amounts are
 * positive and mean money going out.
 */

export const CADENCES = [
  'WEEKLY',
  'BIWEEKLY',
  'MONTHLY',
  'BIMONTHLY',
  'QUARTERLY',
  'SEMIANNUAL',
  'YEARLY',
] as const;
export type Cadence = (typeof CADENCES)[number];

interface CadenceSpec {
  days?: number;
  months?: number;
  perYear: number;
  /** How many days off schedule a payment can be and still be regular. */
  tolerance: number;
  /** Days after the due date before a missing payment is called late. */
  grace: number;
  /** Payments needed to suggest one: with a steady amount, and without. */
  minSteady: number;
  /** null: never suggested when the amount varies (it is just shopping). */
  minVarying: number | null;
}

const SPECS: Record<Cadence, CadenceSpec> = {
  WEEKLY: {
    days: 7,
    perYear: 52,
    tolerance: 2,
    grace: 3,
    minSteady: 4,
    minVarying: null,
  },
  BIWEEKLY: {
    days: 14,
    perYear: 26,
    tolerance: 3,
    grace: 4,
    minSteady: 4,
    minVarying: null,
  },
  MONTHLY: {
    months: 1,
    perYear: 12,
    tolerance: 6,
    grace: 5,
    minSteady: 3,
    minVarying: 4,
  },
  BIMONTHLY: {
    months: 2,
    perYear: 6,
    tolerance: 9,
    grace: 8,
    minSteady: 3,
    minVarying: 3,
  },
  QUARTERLY: {
    months: 3,
    perYear: 4,
    tolerance: 12,
    grace: 10,
    minSteady: 3,
    minVarying: 3,
  },
  SEMIANNUAL: {
    months: 6,
    perYear: 2,
    tolerance: 12,
    grace: 12,
    minSteady: 2,
    minVarying: 3,
  },
  YEARLY: {
    months: 12,
    perYear: 1,
    tolerance: 14,
    grace: 14,
    minSteady: 2,
    minVarying: 3,
  },
};

/** How far back payments are looked for: two yearly payments and a margin. */
export const HISTORY_MONTHS = 25;

export interface LedgerRow {
  id: string;
  date: Date;
  /** Positive: money that went out. */
  amount: number;
  description: string;
  iban: string | null;
  mcc: string | null;
  accountId: string | null;
  categoryId: string | null;
  pending: boolean;
}

export interface Tracked {
  id: string;
  status: 'ACTIVE' | 'ENDED' | 'DISMISSED';
  cadence: Cadence;
  amount: number;
  /** The last payment already seen when `amount` was set. */
  amountKnownOn: Date | null;
  amountVaries: boolean;
  anchorDate: Date;
  matchText: string | null;
  matchIban: string | null;
  skippedUntil: Date | null;
  endedAt: Date | null;
}

/**
 * - upcoming: nothing is owed; `dueDate` is the next one.
 * - due: the date has passed, but it is too early to say it is late (the
 *   grace days are not over, or the bank data does not reach that far).
 * - late: it should have been paid by now.
 * - stopped: several in a row are missing, so it has probably ended.
 */
export type PaymentState = 'upcoming' | 'due' | 'late' | 'stopped';

export interface TrackedState {
  state: PaymentState;
  /** The payment `state` is about. */
  dueDate: Date;
  /** The next one from today on; same as `dueDate` when upcoming. */
  nextDate: Date;
  /** What the next payment should be. */
  expected: number;
  payments: LedgerRow[];
  priceChange: { from: number; to: number; date: Date } | null;
  /** ENDED only: it was charged again after the user ended it. */
  chargedAfterEnd: LedgerRow | null;
  /** Unpaid due dates from `from` to `to`, both included. */
  dueBetween(from: Date, to: Date): Date[];
}

export interface Suggestion {
  name: string;
  cadence: Cadence;
  amount: number;
  amountVaries: boolean;
  anchorDate: Date;
  nextDate: Date;
  matchText: string | null;
  matchIban: string | null;
  payments: LedgerRow[];
}

// ---- Dates ----

const DAY = 86_400_000;
export const utcDay = (d: Date) =>
  new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
export const addDays = (d: Date, days: number) =>
  new Date(d.getTime() + days * DAY);
const daysBetween = (from: Date, to: Date) =>
  Math.round((to.getTime() - from.getTime()) / DAY);

export function addMonths(d: Date, months: number): Date {
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), lastDay)));
}

/** The due date `n` periods from `anchor` (31 January + 1 month: 28/29 Feb). */
export function addPeriods(anchor: Date, cadence: Cadence, n: number): Date {
  const spec = SPECS[cadence];
  return spec.days
    ? addDays(anchor, spec.days * n)
    : addMonths(anchor, spec.months! * n);
}

const periodDays = (cadence: Cadence) => 365.25 / SPECS[cadence].perYear;

/** Which period from `anchor` falls closest to `date`. */
function nearestPeriod(anchor: Date, cadence: Cadence, date: Date): number {
  const guess = Math.round(daysBetween(anchor, date) / periodDays(cadence));
  let best = guess;
  for (const n of [guess - 1, guess + 1]) {
    const off = (k: number) =>
      Math.abs(daysBetween(addPeriods(anchor, cadence, k), date));
    if (off(n) < off(best)) best = n;
  }
  return best;
}

/** How long before its due date a payment already counts as that one's. */
export const earlyDays = (cadence: Cadence) =>
  Math.round(periodDays(cadence) * 0.4);

/** After how many months it comes again; more often counts as every month. */
export const everyMonths = (cadence: Cadence) => SPECS[cadence].months ?? 1;

export const monthlyCost = (amount: number, cadence: Cadence) =>
  (amount * SPECS[cadence].perYear) / 12;

// ---- Recognising the payee ----

export const MONTH_NAMES = new Set(
  (
    'january february march april may june july august september october november december ' +
    'jan feb mar apr jun jul aug sep sept oct nov dec ' +
    'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre ' +
    'ene abr ago dic'
  ).split(' '),
);

/**
 * A description down to the words that stay the same from one payment to the
 * next: no accents, punctuation, numbers, references or month names.
 */
export function normalizePayee(description: string): string {
  const words = description
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter((w) => w.length > 1);
  const stable = words.filter(
    (w) =>
      !/^\d+$/.test(w) &&
      (w.match(/\d/g) ?? []).length < 2 &&
      !/^x+$/.test(w) &&
      !MONTH_NAMES.has(w),
  );
  return (stable.length ? stable : words).join(' ');
}

/**
 * A description as a name: as the bank wrote it, less the references and
 * dates at its end that change every time.
 */
export function payeeName(description: string): string {
  const words = description.trim().split(/\s+/);
  while (words.length > 1 && /^\W*$|\d.*\d/.test(words[words.length - 1])) {
    words.pop();
  }
  return words.join(' ').slice(0, 80);
}

const containsWords = (text: string, words: string) =>
  ` ${text} `.includes(` ${words} `);

// ---- Amounts ----

const relDiff = (a: number, b: number) =>
  b === 0 ? Infinity : Math.abs(a - b) / Math.abs(b);
const sameAmount = (a: number, b: number) =>
  Math.abs(a - b) < 0.011 || relDiff(a, b) <= 0.005;
const round2 = (n: number) => Math.round(n * 100) / 100;

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2
    ? sorted[mid]
    : round2((sorted[mid - 1] + sorted[mid]) / 2);
}

/** A steady price can still move this much from one payment to the next. */
const MAX_PRICE_STEP = 0.6;
/** Bills that vary: this many times the usual, or a fraction of it. */
const MAX_VARIATION = 5;

// ---- Following the payments the user tracks ----

interface Prepared extends LedgerRow {
  payee: string;
}
const prepare = (rows: LedgerRow[]): Prepared[] =>
  rows
    .map((r) => ({ ...r, payee: normalizePayee(r.description) }))
    .sort((a, b) => a.date.getTime() - b.date.getTime());

function recognises(t: Tracked, row: Prepared): boolean {
  if (t.matchText && containsWords(row.payee, t.matchText)) return true;
  return !!t.matchIban && t.matchIban === row.iban;
}

/**
 * Which payments could be `t`'s. When several tracked payments share a payee
 * (two phone lines, two policies with one insurer) each transaction goes to
 * the one whose amount is closest; equal amounts are left for the walk, where
 * whoever comes first takes it.
 */
function shareOut(tracked: Tracked[], rows: Prepared[]) {
  const byId = new Map<string, Prepared[]>(tracked.map((t) => [t.id, []]));
  for (const row of rows) {
    const takers = tracked.filter((t) => recognises(t, row));
    if (!takers.length) continue;
    const closest = Math.min(
      ...takers.map((t) => relDiff(row.amount, t.amount)),
    );
    for (const t of takers) {
      if (relDiff(row.amount, t.amount) <= closest + 1e-9) {
        byId.get(t.id)!.push(row);
      }
    }
  }
  return byId;
}

export interface TrackOptions {
  today: Date;
  /**
   * The last day the ledger is known to be complete for an account (its last
   * bank sync, or its newest transaction). A payment is only late once the
   * data reaches past its grace days: an expired bank consent must not turn
   * every bill into a late one.
   */
  knownUntil: (accountId: string | null) => Date;
  /** How far back the ledger goes, when it is further than usual. */
  months?: number;
}

/** The state of every tracked payment, and the transactions they used. */
export function track(
  tracked: Tracked[],
  ledger: LedgerRow[],
  options: TrackOptions,
): { states: Map<string, TrackedState>; used: Set<string> } {
  const rows = prepare(ledger);
  const used = new Set<string>();
  const states = new Map<string, TrackedState>();
  const candidates = shareOut(tracked, rows);
  const order = { ACTIVE: 0, ENDED: 1, DISMISSED: 2 };
  for (const t of [...tracked].sort(
    (a, b) => order[a.status] - order[b.status],
  )) {
    states.set(t.id, follow(t, candidates.get(t.id)!, used, options));
  }
  return { states, used };
}

function follow(
  t: Tracked,
  rows: Prepared[],
  used: Set<string>,
  { today, knownUntil, months = HISTORY_MONTHS }: TrackOptions,
): TrackedState {
  const spec = SPECS[t.cadence];
  // A due date owns the days from a bit before it to a bit before the next
  // one, so every payment falls under exactly one.
  const early = earlyDays(t.cadence);
  const payments: Prepared[] = [];
  let lastAmount = t.amount;

  // Whether the payee is only ever paid this. If so, a lone payment on time
  // is it whatever the amount, which is how the end of a cheap trial shows.
  const from = addMonths(today, -months);
  const spanDays = rows.length
    ? daysBetween(rows[0].date, rows[rows.length - 1].date)
    : 0;
  const onlyThis = rows.length <= spanDays / periodDays(t.cadence) + 2;

  const take = (due: Date, nextDue: Date): Prepared | null => {
    const start = addDays(due, -early);
    const end = addDays(nextDue, -early);
    const inWindow = rows.filter(
      (r) => !used.has(r.id) && r.date >= start && r.date < end,
    );
    const off = (r: Prepared) => Math.abs(daysBetween(due, r.date));
    const amountOff = (r: Prepared) =>
      Math.min(relDiff(r.amount, lastAmount), relDiff(r.amount, t.amount));
    const plausible = inWindow.filter((r) =>
      t.amountVaries
        ? r.amount <= lastAmount * MAX_VARIATION &&
          r.amount >= lastAmount / MAX_VARIATION
        : amountOff(r) <= MAX_PRICE_STEP,
    );
    let pick: Prepared | null = null;
    if (plausible.length) {
      const score = (r: Prepared) =>
        t.amountVaries || amountOff(r) <= 0.005 ? 0 : amountOff(r);
      pick = plausible.reduce((a, b) =>
        score(b) < score(a) || (score(b) === score(a) && off(b) < off(a))
          ? b
          : a,
      );
    } else if (
      inWindow.length === 1 &&
      onlyThis &&
      off(inWindow[0]) <= spec.tolerance
    ) {
      pick = inWindow[0];
    }
    if (!pick) return null;
    used.add(pick.id);
    payments.push(pick);
    lastAmount = pick.amount;
    return pick;
  };

  // Before the anchor: history only, nothing there can be late.
  let n = Math.min(0, nearestPeriod(t.anchorDate, t.cadence, from));
  for (; n < 0; n++) {
    take(
      addPeriods(t.anchorDate, t.cadence, n),
      addPeriods(t.anchorDate, t.cadence, n + 1),
    );
  }

  // From the anchor on: every due date is paid, skipped or missing.
  let anchor = t.anchorDate;
  let missing: Date[] = [];
  const isSkipped = (due: Date) => !!t.skippedUntil && due <= t.skippedUntil;
  for (;;) {
    const due = addPeriods(anchor, t.cadence, n);
    if (addDays(due, -early) > today) break;
    const paid = take(due, addPeriods(anchor, t.cadence, n + 1));
    if (paid) {
      missing = [];
      // The billing day moved for good, not just to the next working day.
      if (Math.abs(daysBetween(due, paid.date)) > Math.min(5, spec.tolerance)) {
        anchor = paid.date;
        n = 0;
      }
    } else if (due >= today) {
      break; // still to come
    } else if (!isSkipped(due)) {
      missing.push(due);
    }
    n++;
  }

  // (anchor, n) is now the first due date from today on that is not paid.
  const firstOpen = { anchor, n };
  const upcoming = (k: number) =>
    addPeriods(firstOpen.anchor, t.cadence, firstOpen.n + k);
  let skip = 0;
  while (isSkipped(upcoming(skip)) || upcoming(skip) < today) skip++;
  const nextDate = upcoming(skip);

  const last = payments[payments.length - 1] ?? null;
  const known = knownUntil(last?.accountId ?? null);
  const asOf = known < today ? known : today;
  const late = missing.filter((due) => daysBetween(due, asOf) > spec.grace);
  const state: PaymentState =
    late.length >= (spec.days ? 3 : 2)
      ? 'stopped'
      : late.length
        ? 'late'
        : missing.length
          ? 'due'
          : 'upcoming';

  // A pending amount can still change, so it is not a new price yet.
  const settled = [...payments].reverse().find((p) => !p.pending);
  const priceChange =
    t.status === 'ACTIVE' &&
    !t.amountVaries &&
    settled &&
    !(t.amountKnownOn && settled.date <= t.amountKnownOn) &&
    !sameAmount(settled.amount, t.amount)
      ? { from: t.amount, to: settled.amount, date: settled.date }
      : null;

  const expected = t.amountVaries
    ? payments.length
      ? median(payments.slice(-6).map((p) => p.amount))
      : t.amount
    : priceChange
      ? priceChange.to
      : t.amount;

  // Same price, on schedule, after it was meant to be over.
  const endedAt = t.status === 'ENDED' ? t.endedAt : null;
  const chargedAfterEnd = endedAt
    ? ([...payments]
        .reverse()
        .find(
          (p) =>
            daysBetween(utcDay(endedAt), p.date) > 2 &&
            (t.amountVaries || relDiff(p.amount, t.amount) <= 0.05),
        ) ?? null)
    : null;

  return {
    state,
    dueDate: late[0] ?? missing[0] ?? nextDate,
    nextDate,
    expected: round2(expected),
    payments,
    priceChange,
    chargedAfterEnd,
    dueBetween: (start, end) => {
      const dates = missing.filter((d) => d >= start && d <= end);
      for (let k = skip; upcoming(k) <= end; k++) {
        if (upcoming(k) >= start) dates.push(upcoming(k));
      }
      return dates;
    },
  };
}

// ---- Finding new ones ----

/** Cash machines: often the same amount every month, never a bill. */
const NEVER_RECURRING = new Set(['6010', '6011']);
/**
 * Everyday shopping, by merchant category code: groceries, fuel, eating out,
 * pharmacies, transport, parking. Varying amounts there are just shopping,
 * and a steady one needs an extra payment to be believed.
 */
const EVERYDAY = new Set([
  '4111',
  '4121',
  '4131',
  '4784',
  '5411',
  '5422',
  '5441',
  '5451',
  '5462',
  '5499',
  '5541',
  '5542',
  '5812',
  '5813',
  '5814',
  '5912',
  '7523',
]);

/**
 * The latest stretch of payments that keeps to a cadence, if any. `onlyPart`
 * says the payee was also paid other amounts, so two payments a year apart
 * prove nothing.
 */
function analyse(rows: Prepared[], onlyPart = false) {
  for (const cadence of CADENCES) {
    const spec = SPECS[cadence];
    let start = rows.length - 1;
    let gaps = 0;
    while (start > 0) {
      const from = rows[start - 1].date;
      const to = rows[start].date;
      const off = (n: number) =>
        Math.abs(daysBetween(addPeriods(from, cadence, n), to));
      if (off(1) > spec.tolerance) {
        if (off(2) > spec.tolerance) break;
        gaps++; // one missing in between
      }
      start--;
    }
    const run = rows.slice(start);
    if (run.length < 2 || gaps > Math.floor(run.length / 6)) continue;
    if (run.length < 3 && (onlyPart || run.length < rows.length)) continue;

    const amounts = run.map((r) => r.amount);
    const steps = amounts
      .slice(1)
      .filter((a, i) => !sameAmount(a, amounts[i])).length;
    const everyday = run.some((r) => r.mcc && EVERYDAY.has(r.mcc));
    const biggestStep = Math.max(
      ...amounts.slice(1).map((a, i) => relDiff(a, amounts[i])),
    );
    // A subscription changes price now and then; a bill changes every time.
    const steady =
      steps <= (run.length < 7 ? 1 : 2) &&
      biggestStep <= (run.length === 2 ? 0.25 : MAX_PRICE_STEP);
    if (steady) {
      if (run.length < spec.minSteady + (everyday ? 1 : 0)) continue;
    } else {
      if (spec.minVarying === null || everyday) continue;
      if (run.length < spec.minVarying) continue;
      if (Math.max(...amounts) > Math.min(...amounts) * MAX_VARIATION) continue;
    }
    return { cadence, run, varies: !steady };
  }
  return null;
}

/** Payments of about the same amount, for payees that also sell other things. */
function byAmount(rows: Prepared[]): Prepared[][] {
  const sorted = [...rows].sort((a, b) => a.amount - b.amount);
  const groups: Prepared[][] = [];
  for (const row of sorted) {
    const group = groups[groups.length - 1];
    if (group && relDiff(row.amount, group[0].amount) <= 0.01) group.push(row);
    else groups.push([row]);
  }
  return groups.map((g) =>
    g.sort((a, b) => a.date.getTime() - b.date.getTime()),
  );
}

function groupBy(rows: Prepared[], key: (r: Prepared) => string | null) {
  const groups = new Map<string, Prepared[]>();
  for (const row of rows) {
    const k = key(row);
    if (!k) continue;
    const group = groups.get(k);
    if (group) group.push(row);
    else groups.set(k, [row]);
  }
  return groups;
}

/**
 * Payments that look recurring and are not tracked yet. `used` are the
 * transactions tracked payments (ended and turned-down ones too) account for.
 */
export function suggest(
  tracked: Tracked[],
  ledger: LedgerRow[],
  used: Set<string>,
  options: TrackOptions,
): Suggestion[] {
  const rows = prepare(ledger).filter(
    (r) =>
      !used.has(r.id) && !r.pending && !(r.mcc && NEVER_RECURRING.has(r.mcc)),
  );
  const found: Suggestion[] = [];
  const taken = new Set<string>();

  const consider = (
    group: Prepared[],
    match: Pick<Suggestion, 'matchText' | 'matchIban'>,
  ) => {
    const whole = analyse(group);
    const results = whole
      ? [whole]
      : byAmount(group).flatMap((g) => {
          const result = analyse(g, true);
          return result ? [result] : [];
        });
    for (const { cadence, run, varies } of results) {
      const last = run[run.length - 1];
      // The payment date the others agree with most: the 1st, not the 3rd it
      // moved to one month because of a weekend.
      const offBy = (r: Prepared) =>
        run.reduce((sum, other) => {
          const near = nearestPeriod(r.date, cadence, other.date);
          const due = addPeriods(r.date, cadence, near);
          return sum + Math.abs(daysBetween(due, other.date));
        }, 0);
      const base = run.reduce((a, b) => (offBy(b) < offBy(a) ? b : a)).date;
      const n = nearestPeriod(base, cadence, last.date);
      const latest = addPeriods(base, cadence, n);
      // 31 October + 1 month is 30 November, and counting on from there would
      // stay on the 30th.
      const cut =
        !SPECS[cadence].days && latest.getUTCDate() !== base.getUTCDate();
      const anchorDate = cut ? base : latest;
      // Already over: the next one should have been here by now.
      const known = options.knownUntil(last.accountId);
      const asOf = known < options.today ? known : options.today;
      const following = addPeriods(base, cadence, n + 1);
      if (daysBetween(following, asOf) > SPECS[cadence].grace) continue;

      const amounts = run.map((r) => r.amount);
      const amount = varies ? median(amounts.slice(-6)) : last.amount;
      const turnedDown = tracked.some(
        (t) =>
          (t.amountVaries ||
            varies ||
            (t.status === 'DISMISSED' && sameAmount(t.amount, amount))) &&
          run.some((r) => recognises(t, r)),
      );
      if (turnedDown) continue;

      let k = n + 1;
      while (addPeriods(base, cadence, k) < options.today) k++;
      run.forEach((r) => taken.add(r.id));
      found.push({
        name: payeeName(last.description),
        cadence,
        amount,
        amountVaries: varies,
        anchorDate,
        nextDate: addPeriods(base, cadence, k),
        ...match,
        payments: run,
      });
    }
  };

  for (const [payee, group] of groupBy(rows, (r) => r.payee)) {
    consider(group, { matchText: payee, matchIban: null });
  }
  // Payees whose description is different every time, by their account.
  const rest = rows.filter((r) => !taken.has(r.id));
  for (const [iban, group] of groupBy(rest, (r) => r.iban)) {
    consider(group, { matchText: null, matchIban: iban });
  }

  return found.sort(
    (a, b) =>
      monthlyCost(b.amount, b.cadence) - monthlyCost(a.amount, a.cadence),
  );
}
