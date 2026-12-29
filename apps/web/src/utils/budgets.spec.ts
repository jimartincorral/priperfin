import { beforeEach, describe, expect, it } from 'vitest';
import type { BudgetItem } from '../api/client';
import { i18n } from '../i18n/i18n';
import {
  budgetBarPercent,
  budgetHint,
  budgetLabel,
  budgetNote,
  monthName,
  nextMonth,
  plannedPerMonth,
  usedPercent,
} from './budgets';

const money = (value: number) => `€${value}`;

const item = (overrides: Partial<BudgetItem> = {}): BudgetItem => ({
  id: 'food',
  name: 'Food',
  icon: '',
  color: null,
  parentId: null,
  period: 'MONTHLY',
  budget: 100,
  rollover: false,
  carry: 0,
  available: 100,
  spent: 40,
  remaining: 60,
  over: false,
  exceptional: 0,
  budgetedMonths: 1,
  ...overrides,
});

const month = { kind: 'month', months: 1 } as const;
const year = { kind: 'year', months: 12 } as const;

describe('budgets', () => {
  beforeEach(() => i18n.setLocale('en'));

  it('names months and steps over the year end', () => {
    expect(nextMonth('2026-09')).toBe('2026-10');
    expect(nextMonth('2026-12')).toBe('2027-01');
    expect(monthName('2027-01')).toBe('January 2027');
  });

  it('labels a budget by its period', () => {
    expect(budgetLabel(100, 'MONTHLY', money)).toBe('€100 a month');
    expect(budgetLabel(600, 'YEARLY', money)).toBe('€600 a year');
    expect(budgetLabel(null, 'YEARLY', money)).toBe('no budget');
  });

  it('plans a month without counting a group and its subcategories twice', () => {
    expect(plannedPerMonth([
      { id: 'food', budget: 300 },
      { id: 'dining', parentId: 'food', budget: 100 },
      { id: 'home', budget: null },
      { id: 'insurance', parentId: 'home', budget: 600, budgetPeriod: 'YEARLY' },
    ])).toBe(350);
  });

  it('says what a figure includes beyond the plain budget', () => {
    expect(budgetNote(item(), month, money)).toBeNull();
    expect(budgetNote(item({ carry: 20 }), month, money)).toBe('€20 carried over');
    expect(budgetNote(item({ carry: -30 }), month, money)).toBe('€30 overspent before');
    expect(budgetNote(item({ period: 'YEARLY' }), month, money)).toBe('this year');
    expect(budgetNote(item({ period: 'YEARLY', budgetedMonths: 12 }), year, money)).toBeNull();
    expect(budgetNote(item({ budgetedMonths: 2 }), year, money)).toBe('2 of 12 months');
  });

  it('shows the sum behind what there is to spend', () => {
    expect(budgetHint(item(), month, money)).toBe('of €100');
    expect(budgetHint(item({ carry: 20 }), month, money)).toBe('of €100 + €20 carried over');
    expect(budgetHint(item({ carry: -30 }), month, money)).toBe('of €100 − €30 overspent before');
    expect(budgetHint(item({ exceptional: 900 }), month, money)).toBe('of €100 · €900 of it exceptional');
    expect(budgetHint(item({ carry: 20, exceptional: 900 }), month, money)).toBe('of €100 + €20 carried over · €900 of it exceptional');
    expect(budgetHint(item({ period: 'YEARLY' }), month, money)).toBe('of €100 · this year');
  });

  it('draws a used-up budget as full, even with nothing available', () => {
    expect(budgetBarPercent(item())).toBe(40);
    expect(usedPercent(item())).toBe(40);
    const gone = item({ available: -50, spent: 0, over: true });
    expect(budgetBarPercent(gone)).toBe(100);
    expect(usedPercent(gone)).toBeNull();
  });
});
