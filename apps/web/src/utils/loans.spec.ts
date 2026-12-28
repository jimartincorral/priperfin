import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Asset, Loan } from '../api/client';
import { i18n } from '../i18n/i18n';
import { changeText, debtPoints, monthsLater, ownShare, paymentOn, reviewDue, reviewText, saved, termText, whatIf, whatIfChart } from './loans';

const loan = (extra: Partial<Loan> = {}): Loan => ({
  id: 'l', name: 'Mortgage', assetId: 'home', amount: 120000, firstPayment: '2024-02-05', months: 240, firstRate: 3,
  reviewMonths: null, firstReview: null, followPayments: false, startsOn: '2024-01-05',
  owed: 100000, rate: 3, next: { due: '2027-01-05', amount: 665.52, interest: 250, principal: 415.52 },
  paymentsLeft: 189, endsOn: '2042-09-05', interestPaid: 9000, interestLeft: 25000, repaid: 20000,
  nextReview: null, changes: [], years: [], payments: [], likely: [], ...extra,
} as Loan);

beforeEach(() => { i18n.setLocale('en'); localStorage.setItem('priperfin_currency', 'EUR'); });
afterEach(() => { i18n.setLocale('en'); localStorage.removeItem('priperfin_currency'); });

describe('how long', () => {
  it('is said in years and months', () => {
    expect([1, 11, 12, 13, 24, 287].map(termText)).toEqual([
      '1 month', '11 months', '1 year', '1 year and 1 month', '2 years', '23 years and 11 months',
    ]);
    i18n.setLocale('es');
    expect(termText(287)).toBe('23 años y 11 meses');
  });

  it('keeps the day of the payment, or the last of a shorter month', () => {
    expect(monthsLater('2026-01-31', 1)).toBe('2026-02-28');
    expect(monthsLater('2026-01-31', 2)).toBe('2026-03-31');
    expect(monthsLater('2026-12-05', 13)).toBe('2028-01-05');
  });
});

describe('the debt by year', () => {
  const years = [
    { year: 2025, owed: 110000, interest: 3300, principal: 4700, extra: 0 },
    { year: 2026, owed: 100000, interest: 3100, principal: 5000, extra: 5000 },
  ];

  it('tells what was from what is still to come', () => {
    const points = debtPoints(loan({ years }), '2026-12-28');
    expect(points.map((p) => [p.month, p.title, p.open])).toEqual([
      ['2025', 'End of 2025', false], ['2026', 'End of 2026, as it goes now', true],
    ]);
    expect(points[1].details).toEqual([
      { label: 'Interest paid', value: 3100 }, { label: 'Debt paid off', value: 5000 }, { label: 'Repaid early', value: 5000 },
    ]);
  });

  it('says nothing of early repayments when there were none', () => {
    expect(debtPoints(loan({ years: [years[0]] }), '2026-12-28')[0].details).toHaveLength(2);
  });
});

describe('repaying early', () => {
  it('counts from the payment on or after the day', () => {
    expect(['', '2026-12-28', '2027-01-05', '2027-01-06', '2028-01-05', '2090-01-01'].map((d) => paymentOn(loan(), d)))
      .toEqual([1, 1, 1, 2, 13, 189]);
  });

  it('needs an amount, and more than the payment when it is a fixed sum', () => {
    expect(whatIf(loan(), { kind: 'once', amount: 0, from: 1, fee: 0 })).toBeNull();
    expect(whatIf(loan(), { kind: 'total', amount: 600, from: 1, fee: 0 })).toBeNull();
    expect(whatIf(loan({ next: null }), { kind: 'once', amount: 1000, from: 1, fee: 0 })).toBeNull();
  });

  it('saves more when it ends sooner than when the payment goes down', () => {
    const result = whatIf(loan(), { kind: 'once', amount: 10000, from: 1, fee: 0 })!;
    expect(result.lower.months).toBe(result.asNow.months);
    expect(result.shorter.months).toBeLessThan(result.asNow.months);
    expect(saved(result.asNow, result.shorter)).toBeGreaterThan(saved(result.asNow, result.lower));
    expect(saved(result.asNow, result.lower)).toBeGreaterThan(0);
  });

  it('takes the fee off what it saves', () => {
    const free = whatIf(loan(), { kind: 'once', amount: 10000, from: 1, fee: 0 })!;
    const paid = whatIf(loan(), { kind: 'once', amount: 10000, from: 1, fee: 2 })!;
    expect(paid.shorter.fees).toBe(200);
    expect(saved(paid.asNow, paid.shorter)).toBeCloseTo(saved(free.asNow, free.shorter) - 200, 2);
  });

  it('puts both ways on the same years, down to nothing', () => {
    const { points, comparison } = whatIfChart(loan(), whatIf(loan(), { kind: 'once', amount: 10000, from: 1, fee: 0 })!);
    expect(points[0].month).toBe('2027');
    expect(points[points.length - 1]).toMatchObject({ month: '2042', value: 0 });
    expect(comparison.values).toHaveLength(points.length);
    expect(comparison.values[0]!).toBeLessThan(points[0].value);
    expect(comparison.values[comparison.values.length - 1]).toBe(0);
  });
});

describe('what is theirs already', () => {
  const home = { id: 'home', name: 'Flat', worth: 150000 } as Asset;

  it('takes every loan on it into account', () => {
    expect(ownShare(home, [loan(), loan({ id: 'b', owed: 20000 }), loan({ id: 'c', assetId: null, owed: 9000 })]))
      .toEqual({ own: 30000, percent: 20 });
  });

  it('can be less than nothing, and is not said of something worth nothing', () => {
    expect(ownShare(home, [loan({ owed: 160000 })])).toEqual({ own: -10000, percent: -7 });
    expect(ownShare({ ...home, worth: 0 }, [loan()])).toBeNull();
  });
});

describe('a review of the rate', () => {
  it('is worth a word two weeks ahead, and until the new rate is in', () => {
    expect(reviewDue([loan({ nextReview: '2027-01-12' })], '2026-12-28')).toBeNull();
    const near = loan({ nextReview: '2027-01-11' });
    const passed = loan({ id: 'b', name: 'Car', nextReview: '2026-12-01' });
    expect(reviewDue([near, loan()], '2026-12-28')).toBe(near);
    expect(reviewDue([near, passed], '2026-12-28')).toBe(passed);
    expect(reviewText(near, '2026-12-28')).toContain('Mortgage is reviewed on');
    expect(reviewText(passed, '2026-12-28')).toContain('Car was reviewed on');
  });
});

it('puts a change in words', () => {
  expect(changeText({ id: '1', day: '2026-01-01', kind: 'RATE', rate: 2.35 } as any)).toBe('Rate 2.35%');
  expect(changeText({ id: '1', day: '2026-01-01', kind: 'EXTRA', amount: 5000, shorter: true } as any)).toBe('€5,000.00 repaid early, to end sooner');
  expect(changeText({ id: '1', day: '2026-01-01', kind: 'EXTRA', amount: 5000, shorter: false } as any)).toBe('€5,000.00 repaid early, to pay less a month');
  expect(changeText({ id: '1', day: '2026-01-01', kind: 'BALANCE', amount: 90000, months: 100 } as any)).toBe('The bank says €90,000.00 and 100 payments left');
});
