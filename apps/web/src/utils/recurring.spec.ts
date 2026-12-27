import { beforeEach, describe, expect, it } from 'vitest';
import type { RecurringPayment } from '../api/client';
import { en } from '../i18n/en';
import { es } from '../i18n/es';
import { i18n } from '../i18n/i18n';
import {
  changedInput,
  draftFromPayment,
  draftFromTransaction,
  draftIsValid,
  dueLabel,
  paymentStatus,
  simulatorCategory,
  sortPayments,
  toInput,
} from './recurring';
import { GOAL_SAVINGS, UNCATEGORIZED } from './simulator-engine';

const today = '2026-12-27';
const payment = (p: Partial<RecurringPayment> = {}): RecurringPayment => ({
  id: 'r1',
  name: 'Netflix',
  status: 'ACTIVE',
  cadence: 'MONTHLY',
  amount: 12.99,
  amountVaries: false,
  matchText: 'netflix',
  matchIban: null,
  state: 'upcoming',
  dueDate: '2027-01-05',
  nextDate: '2027-01-05',
  expected: 12.99,
  monthlyCost: 12.99,
  priceChange: null,
  chargedAfterEnd: null,
  endedAt: null,
  category: null,
  accountId: null,
  payments: [{ id: 't1', date: '2026-12-05', amount: 12.99 }],
  ...p,
});

describe('recurring payments', () => {
  beforeEach(() => {
    i18n.setLocale('en');
    localStorage.setItem('priperfin_currency', 'EUR');
  });

  it('names today and tomorrow, and the year only when it is far off', () => {
    expect(dueLabel(today, today)).toBe('Due today');
    expect(dueLabel('2026-12-28', today)).toBe('Due tomorrow');
    expect(dueLabel('2026-12-30', today)).toMatch(/30/);
    expect(dueLabel('2026-12-30', today)).not.toMatch(/2026/);
    expect(dueLabel('2027-01-05', today)).not.toMatch(/2027/);
    expect(dueLabel('2027-11-05', today)).toMatch(/2027/);
  });

  it('says the most pressing thing about a payment', () => {
    const change = { from: 12.99, to: 14.99, date: '2026-12-05' };
    expect(paymentStatus(payment(), today).tone).toBe('none');
    expect(paymentStatus(payment({ priceChange: change }), today)).toMatchObject({
      tone: 'warn',
      label: 'Up from €12.99 to €14.99',
    });
    const late = payment({ state: 'late', dueDate: '2026-12-05', priceChange: change });
    expect(paymentStatus(late, today).tone).toBe('bad');
    expect(paymentStatus(late, today).label).toMatch(/^Late/);
    const waiting = payment({ state: 'due', dueDate: '2026-12-26' });
    expect(paymentStatus(waiting, today)).toMatchObject({ tone: 'none' });
    expect(paymentStatus(waiting, today).label).toMatch(/not seen yet/);
    const ended = payment({ status: 'ENDED', endedAt: '2026-11-01' });
    expect(paymentStatus(ended, today).tone).toBe('none');
    expect(paymentStatus({ ...ended, chargedAfterEnd: { date: '2026-12-05', amount: 12.99 } }, today).tone).toBe('bad');
  });

  it('puts what needs a decision first and what ended last', () => {
    const list = [
      payment({ id: 'ended', status: 'ENDED', endedAt: '2026-11-01', dueDate: '2026-11-05' }),
      payment({ id: 'later', dueDate: '2027-02-01' }),
      payment({ id: 'soon', dueDate: '2026-12-28' }),
      payment({ id: 'price', dueDate: '2027-03-01', priceChange: { from: 1, to: 2, date: today } }),
      payment({ id: 'late', state: 'late', dueDate: '2026-12-01' }),
    ];
    expect(sortPayments(list, today).map((p) => p.id)).toEqual(['late', 'price', 'soon', 'later', 'ended']);
  });

  it('starts from a transaction', () => {
    const draft = draftFromTransaction({
      date: '2026-12-05T00:00:00.000Z',
      amount: -12.99,
      description: ' NETFLIX.COM 82331 ',
      counterpartyIban: 'ES12',
    });
    expect(draftIsValid(draft)).toBe(true);
    expect(toInput(draft)).toEqual({
      name: 'NETFLIX.COM',
      cadence: 'MONTHLY',
      amount: 12.99,
      amountVaries: false,
      anchorDate: '2026-12-05',
      matchText: 'NETFLIX.COM 82331',
      matchIban: 'ES12',
    });
  });

  it('needs a name, an amount and a date', () => {
    const draft = draftFromPayment(payment());
    expect(draftIsValid(draft)).toBe(true);
    for (const missing of [{ name: ' ' }, { amount: '' }, { amount: '0' }, { amount: 'x' }, { anchorDate: '' }]) {
      expect(draftIsValid({ ...draft, ...missing })).toBe(false);
    }
  });

  it('sends only what was changed', () => {
    const before = draftFromPayment(payment({ matchIban: 'ES12' }));
    expect(changedInput(before, { ...before })).toEqual({});
    expect(changedInput(before, { ...before, name: 'TV', amount: '14,99' })).toEqual({ name: 'TV', amount: 14.99 });
    expect(changedInput(before, { ...before, matchText: '' })).toEqual({ matchText: '' });
  });

  it('finds the Simulator category of a payment', () => {
    const c = { id: 'c', name: 'Streaming', icon: '', type: 'EXPENSE' as const, parentName: 'Leisure' };
    expect(simulatorCategory(c)).toEqual({ category: 'Leisure', subcategory: 'Streaming' });
    expect(simulatorCategory({ ...c, parentName: null })).toEqual({ category: 'Streaming' });
    expect(simulatorCategory({ ...c, type: 'GOAL' })).toEqual({ category: GOAL_SAVINGS });
    expect(simulatorCategory(null)).toEqual({ category: UNCATEGORIZED });
  });

  it('is translated in full', () => {
    const keys = (o: object) => Object.keys(o).sort();
    expect(keys(es.recurring)).toEqual(keys(en.recurring));
    expect(keys(es.simulator)).toEqual(keys(en.simulator));
  });
});
