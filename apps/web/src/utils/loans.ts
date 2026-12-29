import type { Asset, Loan, LoanChange, RepaymentEffect, RepaymentQuestion } from '../api/client';
import type { ChartComparison, ChartPoint } from '../components/time-chart';
import { i18n } from '../i18n/i18n';
import { runLoan, type ExtraPlan, type LoanRun } from './mortgage';
import { daysBetween, formatDay, money } from './recurring';

/** How a loan reads, and what its charts are made of. Days are YYYY-MM-DD. */

const t = (key: string, params?: Record<string, string | number>) => i18n.t(`loans.${key}`, params);

/** "2.35%" */
export const rateText = (rate: number): string =>
  (rate / 100).toLocaleString(i18n.getLocale(), { style: 'percent', maximumFractionDigits: 3 });

/** "23 years and 11 months" */
export function termText(months: number): string {
  const years = Math.floor(months / 12);
  const rest = months % 12;
  const y = years ? t(years === 1 ? 'year_one' : 'years', { count: years }) : '';
  const m = rest || !years ? t(rest === 1 ? 'month_one' : 'months', { count: rest }) : '';
  return y && m ? t('and', { a: y, b: m }) : y || m;
}

/** "January 2045" */
export function monthText(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString(i18n.getLocale(), { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/** The same day `months` later, or the last one of a shorter month. */
export function monthsLater(day: string, months: number): string {
  const [year, month, date] = day.split('-').map(Number);
  const last = new Date(Date.UTC(year, month + months, 0));
  last.setUTCDate(Math.min(date, last.getUTCDate()));
  return last.toISOString().slice(0, 10);
}

/** The debt at the end of each year, with what was paid in it. */
export function debtPoints(loan: Loan, today: string): ChartPoint[] {
  const thisYear = Number(today.slice(0, 4));
  const extras = loan.years.some((y) => y.extra > 0);
  return loan.years.map((y) => ({
    month: String(y.year),
    title: t(y.year >= thisYear ? 'end_of_ahead' : 'end_of', { year: y.year }),
    value: y.owed,
    open: y.year >= thisYear,
    details: [
      { label: t('interest'), value: y.interest },
      { label: t('paid_off'), value: y.principal },
      ...(extras ? [{ label: t('extra'), value: y.extra }] : []),
    ],
  }));
}

/** Which payment comes on or after a day: 1 is the next one. */
export function paymentOn(loan: Loan, day: string): number {
  if (!loan.next || !day) return 1;
  for (let n = 1; n < loan.paymentsLeft; n++) {
    if (monthsLater(loan.next.due, n - 1) >= day) return n;
  }
  return Math.max(1, loan.paymentsLeft);
}

export interface WhatIf {
  asNow: LoanRun;
  /** The end stays, the payment goes down. */
  lower: LoanRun;
  /** The payment stays, the end comes sooner. */
  shorter: LoanRun;
}

/** Null while there is nothing to repay with. */
export function whatIf(loan: Loan, plan: ExtraPlan): WhatIf | null {
  if (!loan.next || !(plan.amount > 0)) return null;
  const from = {
    owed: loan.owed,
    rate: loan.rate,
    months: loan.paymentsLeft,
    // The next one can be the larger last one
    payment: loan.paymentsLeft > 1 ? loan.next.amount : undefined,
    final: loan.finalPayment,
  };
  const lower = runLoan(from, plan);
  if (!lower.extra) return null;
  return { asNow: runLoan(from), lower, shorter: runLoan(from, plan, true) };
}

/** What a run saves, once the bank has had its fee. */
export const saved = (asNow: LoanRun, run: LoanRun): number =>
  Math.round((asNow.interest - run.interest - run.fees) * 100) / 100;

/** The two ways to go on, as lines with one point a year. */
export function whatIfChart(loan: Loan, { asNow, shorter }: WhatIf): { points: ChartPoint[]; comparison: ChartComparison } {
  const first = loan.next!.due;
  const last = Number(monthsLater(first, asNow.months - 1).slice(0, 4));
  const owedIn = (run: LoanRun, year: number) => {
    // The last payment of the year; December's is the one with the month of 12
    const [y, m] = first.split('-').map(Number);
    const payments = (year - y) * 12 + 13 - m;
    return payments <= 0 ? loan.owed : run.owed[Math.min(payments, run.owed.length) - 1] ?? 0;
  };
  const years = Array.from({ length: last - Number(first.slice(0, 4)) + 1 }, (_, i) => Number(first.slice(0, 4)) + i);
  const values = years.map((year) => owedIn(shorter, year));
  const label = t('sooner');
  return {
    points: years.map((year, i) => ({
      month: String(year),
      title: t('end_of', { year }),
      value: owedIn(asNow, year),
      details: [{ label, value: values[i] }],
    })),
    comparison: { own: t('as_now'), label, values },
  };
}

/** How much of what a loan paid for is theirs already. */
export function ownShare(asset: Asset, loans: Loan[]): { own: number; percent: number } | null {
  if (asset.worth <= 0) return null;
  const owed = loans.filter((l) => l.assetId === asset.id).reduce((sum, l) => sum + l.owed, 0);
  const own = Math.round((asset.worth - owed) * 100) / 100;
  return { own, percent: Math.round((own / asset.worth) * 100) };
}

/** Days before a review that it is worth a word. */
const REMIND_DAYS = 14;

/** The loan whose rate is reviewed next, once that is near or has passed. */
export function reviewDue(loans: Loan[], today: string): Loan | null {
  return loans
    .filter((l) => l.nextReview && daysBetween(today, l.nextReview) <= REMIND_DAYS)
    .sort((a, b) => a.nextReview!.localeCompare(b.nextReview!))[0] ?? null;
}

export function reviewText(loan: Loan, today: string): string {
  const passed = loan.nextReview! <= today;
  return t(passed ? 'review_passed' : 'review_near', { name: loan.name, date: formatDay(loan.nextReview!, today) });
}

/** What is asked about an early repayment. */
export function questionText(q: RepaymentQuestion, today: string): string {
  const what = { amount: money(q.amount), date: formatDay(q.day, today) };
  if (q.from !== 'typed') return t('question', what);
  return t(q.guess === 'LOWER' ? 'question_typed_lower' : 'question_typed_sooner', what);
}

/** What the loan comes to, either way: "€627.90 a month, until January 2051". */
export function effectText(q: RepaymentQuestion, effect: RepaymentEffect): string {
  const { amount, endsOn } = effect === 'SOONER' ? q.sooner : q.lower;
  return t('question_way', { amount: money(amount), end: monthText(endsOn) });
}

/** On other screens: what there is to say about a loan's early repayments. */
export function questionsText(loan: Loan, today: string): string {
  const [first] = loan.questions;
  return loan.questions.length > 1
    ? t('questions_many', { count: loan.questions.length, name: loan.name })
    : t('questions_one', { amount: money(first.amount), date: formatDay(first.day, today), name: loan.name });
}

/** A change, in a line. */
export function changeText(c: LoanChange): string {
  switch (c.kind) {
    case 'RATE':
      return t('change_rate', { rate: rateText(c.rate) });
    case 'EXTRA':
      return t(c.shorter ? 'change_extra_shorter' : 'change_extra_lower', { amount: money(c.amount) });
    case 'BALANCE':
      return c.months
        ? t('change_balance_months', { amount: money(c.amount), count: c.months })
        : t('change_balance', { amount: money(c.amount) });
  }
}
