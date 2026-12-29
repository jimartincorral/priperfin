import {
  addMonths,
  likelyPayments,
  likelyRepayments,
  LoanChangeFacts,
  LoanFacts,
  LoanHistory,
  LoanPayment,
  loanStanding,
  loanYears,
  saysWhat,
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

describe('a larger last payment', () => {
  // A car: 20,000 at 6 %, 48 payments and a last one of 8,500
  const car = (over: Partial<LoanFacts> = {}) =>
    loan({
      amount: 20000,
      months: 49,
      rate: 6,
      finalPayment: 8500,
      ...over,
    });

  it('lowers the others and comes at the end', () => {
    const { instalments } = new LoanHistory(car());
    expect(instalments).toHaveLength(49);
    const { amount } = instalments[0];
    expect(instalments.slice(0, 48).every((r) => r.amount === amount)).toBe(
      true,
    );
    expect(Math.abs(instalments[48].amount - 850000)).toBeLessThan(50);
    expect(instalments[48].owed).toBe(0);
    // What all of them are worth on the first day is what was borrowed
    const worth = instalments.reduce(
      (sum, r, i) => sum + r.amount / 1.005 ** (i + 1),
      0,
    );
    expect(worth / 100).toBeCloseTo(20000, 0);
  });

  it('works without interest', () => {
    const { instalments } = new LoanHistory(
      car({ rate: 0, amount: 13300, finalPayment: 8500 }),
    );
    expect(instalments[0].amount).toBe(10000);
    expect(instalments.at(-1)!.amount).toBe(850000);
  });

  it('stays the last one after an early repayment, either way', () => {
    const extra = (shorter: boolean): LoanChangeFacts => ({
      kind: 'EXTRA',
      day: '2021-02-01',
      amount: 3000,
      shorter,
    });
    const before = new LoanHistory(car()).instalments;
    const lower = new LoanHistory(car({ changes: [extra(false)] })).instalments;
    expect(lower).toHaveLength(49);
    expect(lower[20].amount).toBeLessThan(before[20].amount);
    expect(Math.abs(lower[48].amount - 850000)).toBeLessThan(50);

    const sooner = new LoanHistory(car({ changes: [extra(true)] })).instalments;
    expect(sooner.length).toBeLessThan(43);
    expect(sooner[20].amount).toBe(before[20].amount);
    // Whole months: what is left over makes it a little smaller
    const last = sooner.at(-1)!.amount;
    expect(last).toBeLessThanOrEqual(850100);
    expect(last).toBeGreaterThan(850000 - before[0].amount);
  });

  it('only pays interest when nearly all of it comes at the end', () => {
    const { instalments } = new LoanHistory(
      car({ amount: 8500, finalPayment: 8500 }),
    );
    expect(instalments[0]).toMatchObject({ interest: 4250 });
    expect(instalments[0].principal).toBeLessThan(100);
    expect(instalments.at(-1)!.owed).toBe(0);
  });

  it('is not taken for an early repayment when it is paid', () => {
    const { instalments } = new LoanHistory(car());
    const payments: LoanPayment[] = instalments.map((r, i) => ({
      id: `p${i}`,
      day: r.due,
      amount: r.amount / 100,
    }));
    const h = new LoanHistory(car({ payments }));
    expect(h.shares.get('p48')).toMatchObject({ kind: 'payment' });
    expect(h.extras).toEqual([]);
    expect(h.owed('2030-01-01')).toBe(0);
    expect(payments.some((p) => h.unclear(p))).toBe(false);
  });

  it('nor when it is not in the loan yet', () => {
    const { instalments } = new LoanHistory(car());
    const last = instalments.at(-1)!;
    const found = likelyPayments(
      'Car',
      new LoanHistory(car()),
      [],
      [
        {
          id: 'last',
          day: last.due,
          amount: last.amount / 100,
          text: 'Financing Car',
        },
      ],
      '2026-01-01',
    );
    expect(found).toEqual(['last']);
  });
});

describe('saysWhat', () => {
  it.each([
    ['AMORTIZACIÓN ANTICIPADA PRÉSTAMO 123', 'early'],
    ['Amort. parcial hipoteca', 'early'],
    ['AMORTIZACION PRESTAMO', 'early'],
    ['Cancelación parcial anticipada', 'early'],
    ['Loan overpayment', 'early'],
    ['Liquidación intereses y amortización anticipada', 'early'],
    ['COMISION AMORTIZACION ANTICIPADA', 'charge'],
    ['AMORTIZACION E INTERESES', 'charge'],
    ['SEGURO HOGAR HIPOTECA', 'charge'],
    ['RECIBO PRESTAMO', null],
    ['Amortiguadores coche', null],
    ['Interesting books', null],
  ])('%s: %s', (text, says) => expect(saysWhat(text)).toBe(says));
});

describe('early repayments among the payments', () => {
  const START = '2020-01-01';
  /** What a bank charges for a loan repaid early, without saying how. */
  const charged = (
    extras: Array<[day: string, amount: number, answer: 'SOONER' | 'LOWER']>,
    until: string,
  ): LoanPayment[] => {
    const h = new LoanHistory(
      loan({
        payments: extras.map(([day, amount, answer]) => ({
          id: day,
          day,
          amount,
          answer,
        })),
      }),
    );
    return [
      ...extras.map(([day, amount]) => ({ id: day, day, amount })),
      ...h.instalments
        .filter((r) => r.due <= until)
        .map((r) => ({ id: `m${r.due}`, day: r.due, amount: r.amount / 100 })),
    ];
  };

  it('pay off the debt as soon as they are in the loan', () => {
    const payment = { id: 'x', day: '2020-06-10', amount: 10000 };
    const h = new LoanHistory(loan({ payments: [payment] }));
    expect(h.shares.get('x')).toMatchObject({
      kind: 'extra',
      debt: 1000000,
      interest: 0,
    });
    const without = new LoanHistory(loan());
    expect(h.owed('2020-06-10')).toBe(without.owed('2020-06-10') - 1000000);
    expect(h.unclear(payment)).toBe(true);
    expect(h.isEarly('x')).toBe(true);
  });

  it('say what each way comes to', () => {
    const payment = { id: 'x', day: '2020-06-10', amount: 10000 };
    const h = new LoanHistory(loan({ payments: [payment] }));
    const ways = h.ways(payment)!;
    expect(ways.guess).toBeNull();
    expect(ways.lower.endsOn).toBe('2045-01-01');
    expect(ways.lower.amount).toBeLessThan(63000);
    expect(ways.sooner.amount).toBe(67293);
    expect(ways.sooner.endsOn < '2043-01-01').toBe(true);
    // The same as one that is not in it yet
    expect(new LoanHistory(loan()).ways(payment)).toEqual(ways);
    // And as the loan is once it is answered
    const lower = new LoanHistory(
      loan({ payments: [{ ...payment, answer: 'LOWER' }] }),
    );
    expect(lower.unclear({ ...payment, answer: 'LOWER' })).toBe(false);
    expect(lower.instalments[8].amount).toBe(ways.lower.amount);
    expect(lower.instalments.at(-1)!.due).toBe(ways.lower.endsOn);
  });

  it('never take the month of a payment', () => {
    const payments = [
      { id: 'jun', day: '2020-06-01', amount: 672.93 },
      { id: 'x', day: '2020-06-28', amount: 3000 },
      { id: 'jul', day: '2020-07-01', amount: 672.93 },
      { id: 'aug', day: '2020-08-01', amount: 672.93 },
    ];
    const h = new LoanHistory(loan({ payments }));
    expect(
      payments.map((p) => [
        h.shares.get(p.id)!.kind,
        h.shares.get(p.id)!.instalment?.due,
      ]),
    ).toEqual([
      ['payment', '2020-06-01'],
      ['extra', undefined],
      ['payment', '2020-07-01'],
      ['payment', '2020-08-01'],
    ]);
  });

  it.each([
    ['LOWER', 'LOWER', 'LOWER'],
    ['SOONER', 'SOONER', 'SOONER'],
    ['LOWER', 'SOONER', 'LOWER'],
    ['SOONER', 'LOWER', 'SOONER'],
  ] as const)(
    'the payments since then tell what they changed: %s, %s, %s',
    (...answers) => {
      const days = ['2020-12-15', '2021-12-20', '2023-01-10'];
      const payments = charged(
        answers.map((a, i) => [days[i], 8000 + 1000 * i, a]),
        '2024-01-01',
      );
      const h = new LoanHistory(loan({ payments }));
      expect(h.extras.map((e) => e.payment)).toEqual(days);
      expect(
        payments.slice(0, 3).map((p) => {
          const guess = h.ways(p)!.guess;
          return guess === null ? null : guess ? 'SOONER' : 'LOWER';
        }),
      ).toEqual(answers);
      // Every other payment is its month's, to the cent
      for (const p of payments.slice(3)) {
        const share = h.shares.get(p.id)!;
        expect(share.instalment?.due).toBe(p.day);
        expect(share.instalment?.amount).toBe(Math.round(p.amount * 100));
      }
    },
  );

  it('are known by what they say, however small', () => {
    const small = {
      id: 's',
      day: '2020-06-10',
      amount: 200,
      says: 'early' as const,
    };
    const h = new LoanHistory(loan({ payments: [small] }));
    expect(h.shares.get('s')!.kind).toBe('extra');
    const plain = { ...small, says: null };
    const asked = new LoanHistory(
      loan({
        payments: [{ id: 'jun', day: '2020-06-01', amount: 672.93 }, plain],
      }),
    );
    expect(asked.shares.get('jun')!.kind).toBe('payment');
    expect(asked.shares.get('s')).toMatchObject({ kind: 'unknown', debt: 0 });
    expect(asked.unclear(plain)).toBe(true);
  });

  it('but not when the bank calls each month that', () => {
    const payments = [1, 2, 3].map((n) => ({
      id: `p${n}`,
      day: `2020-0${n + 1}-01`,
      amount: 672.93,
      says: 'early' as const,
    }));
    const h = new LoanHistory(loan({ payments }));
    expect(payments.map((p) => h.shares.get(p.id)!.kind)).toEqual([
      'payment',
      'payment',
      'payment',
    ]);
    // Nor the repayment in it, next to the interest
    const apart = new LoanHistory(
      loan({
        payments: [
          { id: 'i', day: '2020-02-01', amount: 312.5, says: 'charge' },
          { id: 'p', day: '2020-02-01', amount: 360.43, says: 'early' },
        ],
      }),
    );
    expect(apart.shares.get('p')!.kind).toBe('principal');
  });

  it('are asked about when a second payment comes in a month', () => {
    const payments = [
      { id: 'a', day: '2020-06-01', amount: 672.93 },
      { id: 'b', day: '2020-06-02', amount: 672.93 },
      { id: 'fee', day: '2020-06-03', amount: 50, says: 'charge' as const },
      ...['2020-05-01', '2020-04-01', '2020-07-01', '2020-08-01'].map(
        (day) => ({ id: day, day, amount: 672.93 }),
      ),
    ];
    const h = new LoanHistory(loan({ payments }));
    expect(h.shares.get('b')).toMatchObject({ kind: 'unknown', debt: 0 });
    expect(payments.filter((p) => h.unclear(p)).map((p) => p.id)).toEqual([
      'b',
    ]);
    const answered = new LoanHistory(
      loan({
        payments: payments.map((p) =>
          p.id === 'b' ? { ...p, answer: 'SOONER' } : p,
        ),
      }),
    );
    expect(answered.shares.get('b')).toMatchObject({
      kind: 'extra',
      debt: 67293,
    });
  });

  it('are none when the user says so', () => {
    const payment: LoanPayment = {
      id: 'x',
      day: '2020-06-10',
      amount: 5000,
      says: 'early',
      answer: 'NO',
    };
    const h = new LoanHistory(loan({ payments: [payment] }));
    expect(h.shares.get('x')).toMatchObject({ kind: 'unknown', debt: 0 });
    expect(h.unclear(payment)).toBe(false);
    expect(h.extras).toEqual([]);
  });

  it('count once when they were typed in as well, give or take a fee', () => {
    const change: LoanChangeFacts = {
      kind: 'EXTRA',
      day: '2020-06-08',
      amount: 5000,
      shorter: false,
    };
    const payment = { id: 'x', day: '2020-06-10', amount: 5025 };
    const h = new LoanHistory(loan({ changes: [change], payments: [payment] }));
    expect(h.extras).toHaveLength(1);
    expect(h.shares.get('x')).toEqual({
      kind: 'extra',
      debt: 500000,
      interest: 2500,
      instalment: null,
    });
    expect(h.unclear(payment)).toBe(false);
    expect(h.isEarly('x')).toBe(false);
    expect(h.unpaid).toEqual([]);
  });

  it('that were typed in one way and went the other', () => {
    const payments = charged([['2020-12-15', 8000, 'LOWER']], '2021-06-01');
    const change: LoanChangeFacts = {
      kind: 'EXTRA',
      day: '2020-12-15',
      amount: 8000,
      shorter: true,
    };
    const h = new LoanHistory(loan({ changes: [change], payments }));
    expect(h.ways(change as any)!.guess).toBe(false);
  });

  it('ask nothing when nothing is left to change', () => {
    const all = { id: 'x', day: '2020-06-10', amount: 148500 };
    const h = new LoanHistory(loan({ payments: [all] }));
    expect(h.owed('2020-06-10')).toBe(0);
    expect(h.ways(all)).toBeNull();
    const early = { id: 'y', day: '2019-06-10', amount: 5000 };
    expect(h.ways(early)).toBeNull();
    // On the very day of the last payment, or after it
    const late = ['2045-01-01', '2045-03-01'].map((day) => ({
      id: day,
      day,
      amount: 5000,
    }));
    expect(
      late.map((p) => {
        const paid = new LoanHistory(loan({ payments: [p] }));
        return [paid.shares.get(p.id)!.kind, paid.ways(p)];
      }),
    ).toEqual([
      ['unknown', null],
      ['unknown', null],
    ]);
  });

  describe('that are not in the loan yet', () => {
    const one = (
      id: string,
      amount: number,
      text: string,
      day = '2020-06-10',
    ) => ({ id, day, amount, text, says: saysWhat(text) }) as const;
    const find = (
      candidates: ReturnType<typeof one>[],
      linked: string[] = [],
      others: string[] = [],
    ) =>
      likelyRepayments(
        'Hipoteca Casa',
        new LoanHistory(loan()),
        linked.map((text) => ({ text })),
        candidates,
        others,
        '2021-01-01',
      );

    it('say so, or read like the others and are far larger', () => {
      const candidates = [
        one('says', 300, 'AMORTIZACION ANTICIPADA'),
        one('named', 5000, 'Transferencia hipoteca casa'),
        one('same', 5000, 'RECIBO PRESTAMO 0042'),
        one('holiday', 5000, 'Viajes'),
        one('insurance', 1200, 'Seguro hipoteca casa'),
        one('small', 700, 'Hipoteca casa'),
        one(
          'before',
          5000,
          'AMORTIZACION ANTICIPADA',
          START.replace('20', '19'),
        ),
        one('ahead', 5000, 'AMORTIZACION ANTICIPADA', '2021-02-01'),
        one('too much', 200000, 'AMORTIZACION ANTICIPADA'),
      ];
      expect(find(candidates, ['RECIBO PRESTAMO 0041'])).toEqual([
        'says',
        'named',
        'same',
      ]);
    });

    it("are not another loan's", () => {
      const candidates = [one('car', 2000, 'Amortizacion parcial coche')];
      expect(find(candidates, [], ['Coche'])).toEqual([]);
      expect(find(candidates)).toEqual(['car']);
    });
  });
});
