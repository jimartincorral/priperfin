import {
  BankFigure,
  booksFor,
  CheckTransaction,
  compare,
  explain,
  searchWindow,
} from './bank-check';
import { addDays } from '../monthly-balances/ledger';

let next = 0;
const tx = (
  day: string,
  amount: number,
  over: Partial<CheckTransaction> = {},
): CheckTransaction => ({
  id: `t${++next}`,
  day,
  amount,
  description: `Shop ${next}`,
  pending: false,
  bookedOn: null,
  byHand: false,
  ...over,
});

const figure = (
  day: string,
  amount: number,
  over: Partial<BankFigure> = {},
): BankFigure => ({ day, asOf: day, amount, booked: true, ...over });

/** An account that starts at 1000 and spends something else every day. */
const daily = Array.from({ length: 20 }, (_, i) =>
  tx(addDays('2026-12-01', i), -(10 + i * 1.37)),
);
const spentBy = (day: string) =>
  daily.filter((t) => t.day <= day).reduce((sum, t) => sum + t.amount, 0);

/** The bank's figures for those days, `lag` days behind. */
const figures = (from: number, to: number, off = 0, lag = 0) =>
  Array.from({ length: to - from + 1 }, (_, i) => {
    const day = addDays('2026-12-01', from + i);
    return figure(day, 1000 + off + spentBy(addDays(day, -lag)));
  });

const check = (
  bank: BankFigure[],
  transactions: CheckTransaction[],
  over: {
    type?: string;
    initialBalance?: number;
    ignored?: number | null;
    monthly?: Array<{ month: string; balance: number }>;
    elsewhere?: Array<CheckTransaction & { accountName: string | null }>;
  } = {},
) => {
  const account = {
    type: over.type ?? 'DEBIT',
    initialBalance: over.initialBalance ?? 1000,
  };
  const monthly = over.monthly ?? [];
  const books = booksFor(account, monthly, transactions);
  const comparison = compare(
    {
      type: account.type,
      ignored: over.ignored ?? null,
      hasStart: account.initialBalance !== 0 || monthly.length > 0,
    },
    bank,
    books,
  );
  return {
    ...comparison,
    causes: explain(
      comparison,
      account,
      books.ledger,
      transactions,
      over.elsewhere ?? [],
      (a, b) => a === b,
    ),
  };
};

describe('compare', () => {
  it('has nothing to say before the bank has', () => {
    expect(check([], daily)).toMatchObject({ state: 'UNKNOWN', bank: null });
  });

  it('agrees to the day, and when the bank is days behind', () => {
    for (const lag of [0, 1, 3]) {
      expect(check(figures(5, 12, 0, lag), daily).state).toBe('MATCH');
    }
  });

  it('goes by the day the bank gives with its figure', () => {
    const late = figure('2026-12-15', 1000 + spentBy('2026-12-07'));
    expect(check([late], daily).state).toBe('CHECKING');
    expect(check([{ ...late, asOf: '2026-12-07' }], daily).state).toBe('MATCH');
  });

  it('leaves pending transactions out of a booked balance only', () => {
    const pending = tx('2026-12-10', -45, { pending: true });
    const at = (booked: boolean, amount: number) =>
      check([figure('2026-12-10', amount, { booked })], [pending]).state;
    expect(at(true, 1000)).toBe('MATCH');
    expect(at(false, 955)).toBe('MATCH');
  });

  it('goes by the days the bank booked things on, when it said', () => {
    // Every card payment is booked two days after it was made.
    const late = daily.map((t) => ({ ...t, bookedOn: addDays(t.day, 2) }));
    const bank = (off: number, from: number, to: number) =>
      figures(from, to, off, 2);
    expect(check(bank(0, 5, 9), late).state).toBe('MATCH');
    expect(
      check([...bank(0, 5, 9), ...bank(-45.1, 10, 11)], late),
    ).toMatchObject({
      state: 'OFF',
      difference: -45.1,
      lastMatch: '2026-12-10',
      since: '2026-12-11',
    });
  });

  it("does not carry last month's payments over a new starting balance", () => {
    const old = tx('2026-11-30', -20, { bookedOn: '2026-12-02' });
    const bank = [figure('2026-12-04', 500), figure('2026-12-05', 500)];
    const monthly = [{ month: '2026-12', balance: 500 }];
    expect(check(bank, [old], { monthly }).state).toBe('MATCH');
  });

  it('is only sure of a difference seen on two days', () => {
    // A payment the bank has counted and not listed yet.
    const bank = [...figures(5, 9), figure('2026-12-11', 500)];
    expect(check(bank, daily)).toMatchObject({ state: 'CHECKING' });
    expect(check(figures(5, 9, 25), daily)).toMatchObject({
      state: 'OFF',
      difference: 25,
    });
  });

  it('finds the same difference on a busy account whose bank runs behind', () => {
    const bank = [...figures(3, 7, 0, 1), ...figures(8, 12, -45.1, 1)];
    expect(check(bank, daily)).toMatchObject({
      state: 'OFF',
      difference: -45.1,
      lastMatch: '2026-12-08',
      since: '2026-12-09',
      always: false,
    });
  });

  it('is not put off by one odd day in between', () => {
    const bank = figures(5, 12, 30);
    bank[6] = figure(bank[6].day, 1);
    expect(check(bank, daily)).toMatchObject({ state: 'OFF', difference: 30 });
  });

  it('waits for the bank to list what was typed in, then says it is not there', () => {
    const cash = tx('2026-12-10', -33.33, { byHand: true });
    const books = [...daily, cash];
    expect(check(figures(5, 13), books).state).toBe('MATCH');
    const later = check(figures(5, 18), books);
    expect(later).toMatchObject({
      state: 'OFF',
      difference: 33.33,
      lastMatch: '2026-12-09',
      since: '2026-12-10',
    });
    expect(later.causes).toEqual([{ kind: 'by_hand', transactions: [cash] }]);
  });

  it('agrees again as soon as the missing transaction is added', () => {
    const bank = [...figures(3, 7), ...figures(8, 12, -45.1)];
    const fixed = [...daily, tx('2026-12-09', -45.1, { byHand: true })];
    expect(check(bank, fixed).state).toBe('MATCH');
  });

  it('reports a difference left alone only once it changes', () => {
    expect(check(figures(5, 9, 25), daily, { ignored: 25 }).state).toBe(
      'IGNORED',
    );
    expect(check(figures(5, 9, 26), daily, { ignored: 25 }).state).toBe('OFF');
  });

  describe('credit cards', () => {
    const owed = (day: string) => -(200 + -spentBy(day));
    const card = { type: 'CREDIT', initialBalance: 200 };
    const bank = (sign: number, off = 0, days = 5) =>
      Array.from({ length: days }, (_, i) => {
        const day = addDays('2026-12-04', i);
        return figure(day, sign * (owed(day) + off));
      });

    it('reads the balance whichever sign the bank gives it', () => {
      expect(check(bank(1), daily, card).state).toBe('MATCH');
      expect(check(bank(-1), daily, card).state).toBe('MATCH');
    });

    it('does not guess when they never agreed', () => {
      const left = Array.from({ length: 5 }, (_, i) => {
        const day = addDays('2026-12-04', i);
        return figure(day, 3000 + owed(day));
      });
      expect(check(left, daily, card)).toMatchObject({
        state: 'UNKNOWN',
        causes: [],
      });
    });

    it('spots a difference after they did', () => {
      const days = bank(-1, 0, 3).concat(
        [3, 4, 5].map((i) => {
          const day = addDays('2026-12-04', i);
          return figure(day, -(owed(day) - 12));
        }),
      );
      expect(check(days, daily, card)).toMatchObject({
        state: 'OFF',
        difference: -12,
      });
    });
  });
});

describe('explain', () => {
  const before = figures(3, 7);

  it('says at once when an account was never given a starting balance', () => {
    const result = check(figures(5, 5), daily, { initialBalance: 0 });
    expect(result).toMatchObject({ state: 'OFF', difference: 1000 });
    expect(result.causes).toEqual([
      { kind: 'start', month: null, current: 0, corrected: 1000 },
    ]);
  });

  it('blames the starting balance when it was off from the first figure', () => {
    expect(check(figures(5, 9, -50), daily).causes[0]).toEqual({
      kind: 'start',
      month: null,
      current: 1000,
      corrected: 950,
    });
  });

  it("blames a month's starting balance that does not follow from the last", () => {
    const old = [tx('2026-11-20', -100), tx('2026-12-03', -10)];
    const bank = [
      figure('2026-11-28', 900),
      figure('2026-11-29', 900),
      figure('2026-12-06', 890),
      figure('2026-12-07', 890),
    ];
    const result = check(bank, old, {
      monthly: [{ month: '2026-12', balance: 960 }],
    });
    expect(result).toMatchObject({ state: 'OFF', difference: -60 });
    expect(result.causes[0]).toEqual({
      kind: 'start',
      month: '2026-12',
      current: 960,
      corrected: 900,
    });
  });

  it('finds a payment that is in twice, the typed one first', () => {
    const bankRow = tx('2026-12-09', -45.1);
    const typed = tx('2026-12-10', -45.1, { byHand: true });
    const bank = [
      ...before,
      ...figures(8, 18).map((f) => ({ ...f, amount: f.amount - 45.1 })),
    ];
    const result = check(bank, [...daily, bankRow, typed]);
    expect(result).toMatchObject({ state: 'OFF', difference: 45.1 });
    expect(result.causes).toEqual([
      { kind: 'duplicate', transactions: [typed, bankRow] },
    ]);
  });

  it('does not take two payments of one amount to different shops for one', () => {
    const rows = [tx('2026-12-09', -45.1), tx('2026-12-10', -45.1)];
    const bank = [
      ...before,
      ...figures(10, 14).map((f) => ({ ...f, amount: f.amount - 45.1 })),
    ];
    expect(check(bank, [...daily, ...rows]).causes).toEqual([]);
  });

  it('adds up several typed in, or lists them when they do not add up', () => {
    const typed = [
      tx('2026-12-08', -5, { byHand: true }),
      tx('2026-12-09', -7.5, { byHand: true }),
    ];
    const rows = [...daily, ...typed];
    expect(check(figures(3, 18), rows).causes).toEqual([
      { kind: 'by_hand', transactions: typed },
    ]);
    const bank = [...before, ...figures(8, 18, -3)];
    expect(check(bank, rows).causes).toEqual([
      { kind: 'by_hand_other', transactions: typed },
    ]);
  });

  it('finds the missing one under another account', () => {
    const bank = [...before, ...figures(8, 12, -45.1)];
    const other = { ...tx('2026-12-09', -45.1), accountName: 'Cash' };
    const far = { ...tx('2026-10-09', -45.1), accountName: 'Cash' };
    expect(check(bank, daily, { elsewhere: [far, other] }).causes).toEqual([
      { kind: 'elsewhere', transactions: [other] },
    ]);
  });

  it('says where to look when nothing explains it', () => {
    const result = check([...before, ...figures(8, 12, -45.1)], daily);
    expect(result.causes).toEqual([]);
    expect(searchWindow(result)).toEqual({
      from: '2026-12-01',
      to: '2026-12-13',
    });
  });
});
