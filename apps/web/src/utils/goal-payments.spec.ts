import { beforeEach, describe, expect, it } from 'vitest';
import type { PaidGoal, SavingsGoal } from '../api/client';
import { i18n } from '../i18n/i18n';
import { askText, followsLink, paidText, questionOf } from './goal-payments';

const goal = (over: Partial<SavingsGoal> = {}): SavingsGoal => ({
  id: 'g1', name: 'Insurance', targetAmount: '620', savedAmount: '650', startDate: '', targetDate: null,
  categoryId: null, isEvergreen: false, targetMonths: null,
  follows: { kind: 'bill', id: 'ins', name: 'Insurance', over: false },
  payment: { id: 't1', key: 'k', day: '2027-03-18', amount: 620, description: 'INSURER LTD' },
  settled: true,
  ...over,
});
const ask = (over: Partial<SavingsGoal> = {}) => askText(questionOf(goal(over))!, '2027-03-20');
const loan = { kind: 'loan' as const, id: 'car', name: 'Car', over: true };

beforeEach(() => {
  i18n.setLocale('en');
  localStorage.setItem('priperfin_currency', 'EUR');
});

describe('questionOf', () => {
  it('is only about what was paid', () => {
    expect(questionOf(goal({ settled: false, payment: null }))).toBeNull();
    expect(questionOf(goal({ follows: null, payment: null }))).toBeNull();
    expect(questionOf(goal())).toMatchObject({ goalId: 'g1', amount: 620, saved: 650 });
  });
});

describe('askText', () => {
  it('says what each answer does to the savings of a bill', () => {
    const { title, detail } = ask();
    expect(title).toMatch(/^Insurance: €620\.00 was paid on Mar 18.*Did these savings pay it\?$/);
    expect(detail).toBe(
      'INSURER LTD. Saved for it: €650.00. If so, €620.00 leaves the goal and €30.00 stays for the next one. If not, all of it stays for the next one.',
    );
    expect(ask({ savedAmount: '620' }).detail).toContain('leaves the goal and it starts again');
  });

  it('never takes more than was saved', () => {
    expect(ask({ savedAmount: '200' }).detail).toContain('If so, €200.00 leaves the goal and it starts again.');
  });

  it('frees what a loan no longer needs', () => {
    expect(ask({ name: 'Car', follows: loan }).detail).toContain('€30.00 is free again. If not, all of it is free for other goals.');
  });

  it('asks about a loan that ended without a known payment', () => {
    const { title, detail } = ask({ name: 'Car', follows: loan, payment: null, targetAmount: '7000', savedAmount: '7000' });
    expect(title).toBe('Car is paid off. Did these savings pay its last €7,000.00?');
    expect(detail.startsWith('Saved for it: €7,000.00.')).toBe(true);
  });

  it('asks nothing about savings when there are none', () => {
    expect(ask({ savedAmount: '0' })).toEqual({
      title: expect.stringContaining('Nothing was saved for it.'),
      detail: 'INSURER LTD',
    });
    expect(ask({ savedAmount: '0', follows: loan, payment: null }).title).toContain('Nothing was saved for its last payment.');
  });
});

describe('paidText', () => {
  const paid = (fromSavings: number) =>
    paidText({ id: 'p', name: 'x', kind: 'bill', paidOn: '2027-03-18', amount: 620, fromSavings, latest: true } as PaidGoal, '2027-03-20');
  it('says how much of it was saved', () => {
    expect(paid(620)).toMatch(/^Paid on Mar 18.*, all from its savings$/);
    expect(paid(200)).toContain('€200.00 from its savings');
    expect(paid(0)).toContain('with other money');
  });
});

it('links to the loan, or to the bills', () => {
  expect(followsLink(loan)).toBe('loans?loan=car');
  expect(followsLink({ ...loan, kind: 'bill' })).toBe('recurring');
});
