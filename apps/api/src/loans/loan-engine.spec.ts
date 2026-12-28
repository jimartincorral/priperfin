import {
  addMonths,
  likelyPayments,
  LoanChangeFacts,
  LoanFacts,
  LoanHistory,
  loanStanding,
  loanYears,
} from './loan-engine';

const loan = (over: Partial<LoanFacts> = {}): LoanFacts => ({
  amount: 150000,
  firstPayment: '2020-02-01',
  months: 300,
  rate: 2.5,
  reviewMonths: null,
  firstReview: null,
  changes: [],
  payments: [],
  ...over,
});
const sum = (h: LoanHistory, of: 'interest' | 'principal') =>
  h.instalments.reduce((t, r) => t + r[of], 0) / 100;

describe('addMonths', () => {
  it('stays inside a shorter month and comes back', () => {
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
    expect(addMonths('2024-01-31', 2)).toBe('2024-03-31');
    expect(addMonths('2024-01-31', -2)).toBe('2023-11-30');
    expect(addMonths('2024-12-15', 1)).toBe('2025-01-15');
  });
});

/**
 * The figures come from HipoCalc, which does not round each month as a bank
 * does: half a cent on every payment is up to a euro after ten years.
 */
const withinAEuro = (cents: number, expected: number) =>
  expect(Math.abs(cents / 100 - expected)).toBeLessThan(1);

describe('LoanHistory, against the calculator', () => {
  it('works out a loan that never changes', () => {
    const h = new LoanHistory(loan());
    expect(h.instalments).toHaveLength(300);
    expect(h.instalments[0]).toEqual({
      due: '2020-02-01',
      amount: 67293,
      interest: 31250,
      principal: 36043,
      owed: 14963957,
    });
    expect(h.owed('2019-12-31')).toBe(0);
    expect(h.owed('2020-01-01')).toBe(15000000);
    expect(h.owed('2020-01-31')).toBe(15000000);
    expect(h.owed('2020-02-01')).toBe(14963957);
    expect(h.owed('2021-01-01') / 100).toBeCloseTo(145624.99, 0);
    withinAEuro(h.owed('2030-01-01'), 100920.21);
    expect(sum(h, 'interest')).toBeCloseTo(51877.53, -1);
    expect(sum(h, 'principal')).toBe(150000);
    expect(h.instalments.at(-1)!.due).toBe('2045-01-01');
    expect(h.owed('2045-01-01')).toBe(0);
  });

  it('lowers the payment after an early repayment', () => {
    const h = new LoanHistory(
      loan({
        changes: [
          { day: '2021-01-01', kind: 'EXTRA', amount: 10000, shorter: false },
        ],
      }),
    );
    expect(h.owed('2021-01-01') / 100).toBeCloseTo(135624.99, 0);
    expect(h.instalments[12].amount / 100).toBeCloseTo(626.72, 1);
    expect(h.instalments).toHaveLength(300);
    expect(sum(h, 'interest')).toBeCloseTo(48569.21, -1);
  });

  it('or ends sooner with the same payment', () => {
    const h = new LoanHistory(
      loan({
        changes: [
          { day: '2021-01-01', kind: 'EXTRA', amount: 10000, shorter: true },
        ],
      }),
    );
    expect(h.instalments[12].amount).toBe(67293);
    expect(h.instalments).toHaveLength(274);
    withinAEuro(h.owed('2030-01-01'), 88399.92);
    expect(sum(h, 'interest')).toBeCloseTo(44144.22, -1);
  });

  it('works without interest', () => {
    const h = new LoanHistory(loan({ amount: 12000, months: 24, rate: 0 }));
    expect(h.instalments[0]).toMatchObject({ amount: 50000, interest: 0 });
    expect(h.owed('2021-01-01')).toBe(600000);
    expect(h.instalments).toHaveLength(24);
  });
});

describe('LoanHistory, when things change', () => {
  const change = (...changes: LoanChangeFacts[]) =>
    new LoanHistory(loan({ changes }));

  it('takes a new rate from its day on and keeps the end', () => {
    const h = change({ day: '2021-01-01', kind: 'RATE', rate: 4 });
    expect(h.instalments[11].amount).toBe(67293);
    // 145,625 over 288 months at 4 %
    expect(h.instalments[12].interest).toBe(Math.round((14562500 * 0.04) / 12));
    expect(h.instalments[12].amount / 100).toBeCloseTo(787.52, 0);
    expect(h.instalments).toHaveLength(300);
    expect(h.rate('2020-12-31')).toBe(2.5);
    expect(h.rate('2021-01-01')).toBe(4);
  });

  it('counts interest by the day in the month something changed', () => {
    const h = change({
      day: '2020-02-16',
      kind: 'EXTRA',
      amount: 49639.57,
      shorter: false,
    });
    // 15 of 29 days on all of it, 14 on what was left
    const r = 0.025 / 12;
    expect(h.instalments[1].interest).toBe(
      Math.round((14963957 * r * 15 + 10000000 * r * 14) / 29),
    );
  });

  it("follows the bank's own figure, and how many payments it says are left", () => {
    const h = change({
      day: '2025-06-10',
      kind: 'BALANCE',
      amount: 90000,
      months: 120,
    });
    expect(h.owed('2025-06-09')).toBeGreaterThan(9000000);
    expect(h.owed('2025-06-10')).toBe(9000000);
    expect(h.instalments.filter((r) => r.due > '2025-06-10')).toHaveLength(120);
    expect(h.instalments.at(-1)!.owed).toBe(0);
  });

  it('ends when it is all repaid', () => {
    const h = change({
      day: '2022-03-10',
      kind: 'EXTRA',
      amount: 999999,
      shorter: false,
    });
    expect(h.owed('2022-03-10')).toBe(0);
    expect(h.instalments.at(-1)!.due).toBe('2022-03-01');
    const standing = loanStanding(h, loan(), '2022-04-01');
    expect(standing).toMatchObject({
      owed: 0,
      next: null,
      paymentsLeft: 0,
      endsOn: '2022-03-10',
    });
  });

  it('asks for the next rate of a variable loan once', () => {
    const variable = (changes: LoanChangeFacts[] = []) =>
      new LoanHistory(
        loan({ reviewMonths: 12, firstReview: '2021-01-01', changes }),
      );
    expect(variable().nextReview('2020-06-01')).toBe('2021-01-01');
    // Only the last one missed, not every one since
    expect(variable().nextReview('2023-06-01')).toBe('2023-01-01');
    const typedIn: LoanChangeFacts = {
      day: '2020-12-20',
      kind: 'RATE',
      rate: 3,
    };
    expect(variable([typedIn]).nextReview('2020-12-21')).toBe('2022-01-01');
    expect(new LoanHistory(loan()).nextReview('2023-06-01')).toBeNull();
    expect(variable().nextReview('2050-01-01')).toBeNull();
  });
});

describe('what a payment was', () => {
  const shares = (
    payments: Array<[string, string, number]>,
    changes: LoanChangeFacts[] = [],
  ) => {
    const h = new LoanHistory(
      loan({
        changes,
        payments: payments.map(([id, day, amount]) => ({ id, day, amount })),
      }),
    );
    return { h, of: (id: string) => h.shares.get(id)! };
  };

  it('splits a payment into interest and debt', () => {
    const { of } = shares([['a', '2020-02-03', 672.93]]);
    expect(of('a')).toMatchObject({
      kind: 'payment',
      interest: 31250,
      debt: 36043,
    });
  });

  it('uses what the bank charged when it is a few cents off', () => {
    const { of } = shares([['a', '2020-02-01', 673.1]]);
    expect(of('a')).toMatchObject({ interest: 31250, debt: 36060 });
  });

  it('knows interest and repayment charged apart', () => {
    const { of } = shares([
      ['i', '2020-02-01', 312.6],
      ['p', '2020-02-01', 360.33],
    ]);
    expect(of('i')).toMatchObject({ kind: 'interest', interest: 31260 });
    expect(of('i').debt).toBe(0);
    expect(of('p')).toMatchObject({ kind: 'principal', debt: 36033 });
    expect(of('p').interest).toBe(0);
  });

  it('gives a payment made late its own month', () => {
    const { of } = shares([
      ['jan', '2020-03-01', 672.93],
      ['feb', '2020-03-01', 672.93],
    ]);
    expect(of('jan').instalment!.due).not.toBe(of('feb').instalment!.due);
    expect([of('jan'), of('feb')].map((s) => s.kind)).toEqual([
      'payment',
      'payment',
    ]);
  });

  it('knows an early repayment that was typed in', () => {
    const { of } = shares(
      [['x', '2021-01-04', 10000]],
      [{ day: '2021-01-01', kind: 'EXTRA', amount: 10000, shorter: false }],
    );
    expect(of('x')).toMatchObject({
      kind: 'extra',
      interest: 0,
      debt: 1000000,
    });
  });

  it('leaves alone what belongs to no month', () => {
    const { of } = shares([['a', '2015-01-01', 672.93]]);
    expect(of('a')).toMatchObject({ kind: 'unknown', debt: 0 });
  });

  it('lets the debt go down the day the money left', () => {
    const { h } = shares([['a', '2020-02-04', 672.93]]);
    expect(h.owed('2020-02-03')).toBe(15000000);
    expect(h.owed('2020-02-04')).toBe(14963957);
    expect(h.owed('2020-03-01')).toBeLessThan(14963957);
  });
});

describe('likelyPayments', () => {
  const find = (
    candidates: Array<[string, string, number, string]>,
    linked: Array<[string, string, number, string]> = [],
    over: Partial<LoanFacts> = {},
    today = '2020-06-15',
  ) => {
    const of = ([id, day, amount, text]: [string, string, number, string]) => ({
      id,
      day,
      amount,
      text,
    });
    const h = new LoanHistory(loan({ payments: linked.map(of), ...over }));
    return likelyPayments(
      'Hipoteca casa',
      h,
      linked.map(of),
      candidates.map(of),
      today,
    );
  };

  it('finds them by amount and day, one a month', () => {
    expect(
      find([
        ['feb', '2020-02-03', 672.93, 'RECIBO 0182'],
        ['same', '2020-02-05', 672.93, 'RENT'],
        ['mar', '2020-03-02', 672.93, 'RECIBO 0182'],
        ['far', '2020-04-15', 672.93, 'RECIBO 0182'],
        ['shop', '2020-03-02', 312.5, 'SUPERMARKET'],
        ['near', '2020-05-01', 690, 'SCHOOL'],
      ]),
    ).toEqual(['feb', 'mar']);
  });

  it('lets the amount be further off when the name says so', () => {
    expect(find([['a', '2020-02-10', 750, 'CUOTA HIPOTECA 123']])).toEqual([
      'a',
    ]);
  });

  it('and when it reads like one already in it', () => {
    expect(
      find(
        [
          ['b', '2020-03-09', 600, 'RECIBO PRESTAMO 0002'],
          ['c', '2020-03-09', 600, 'SOMETHING ELSE'],
        ],
        [['a', '2020-02-01', 672.93, 'RECIBO PRESTAMO 0001']],
      ),
    ).toEqual(['b']);
  });

  it('does not offer a month that has its payment', () => {
    expect(
      find(
        [['again', '2020-02-02', 672.93, 'RENT']],
        [['a', '2020-02-01', 672.93, 'RECIBO']],
      ),
    ).toEqual([]);
  });

  it('finds interest and repayment charged on the same day', () => {
    expect(
      find([
        ['i', '2020-02-01', 312.5, 'LIQUIDACION'],
        ['p', '2020-02-01', 360.43, 'AMORTIZACION'],
        ['shop', '2020-03-01', 311.75, 'SUPERMARKET'],
      ]),
    ).toEqual(['i', 'p']);
  });

  it('finds the money of an early repayment', () => {
    expect(
      find([['x', '2020-05-06', 5000, 'TRASPASO']], [], {
        changes: [
          { day: '2020-05-04', kind: 'EXTRA', amount: 5000, shorter: true },
        ],
      }),
    ).toEqual(['x']);
  });
});

describe('loanStanding and loanYears', () => {
  it('says how it stands on a day', () => {
    const facts = loan();
    const s = loanStanding(new LoanHistory(facts), facts, '2021-01-15');
    expect(s).toMatchObject({
      rate: 2.5,
      paymentsLeft: 288,
      endsOn: '2045-01-01',
      nextReview: null,
    });
    expect(s.next!.due).toBe('2021-02-01');
    expect(s.owed + s.repaid).toBeCloseTo(150000, 2);
    expect(s.interestPaid + s.interestLeft).toBeCloseTo(51877.5, -1);
  });

  it('adds up each year', () => {
    const years = loanYears(
      new LoanHistory(
        loan({
          changes: [
            { day: '2021-01-01', kind: 'EXTRA', amount: 10000, shorter: false },
          ],
        }),
      ),
    );
    expect(years[0]).toMatchObject({ year: 2020, extra: 0 });
    expect(years[1]).toMatchObject({ year: 2021, extra: 10000 });
    expect(years.at(-1)).toMatchObject({ year: 2045, owed: 0 });
    const principal = years.reduce((t, y) => t + y.principal + y.extra, 0);
    expect(principal).toBeCloseTo(150000, 2);
  });
});
