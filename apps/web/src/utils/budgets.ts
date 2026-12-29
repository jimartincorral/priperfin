import type { BudgetItem, BudgetPeriod, BudgetReport } from '../api/client';
import { i18n } from '../i18n/i18n';
import { spentNote } from './exceptional';

/** How budgets read, shared by Expenses, Reports and Categories. */

const t = (key: string, params?: Record<string, string | number>) =>
  i18n.t(`budgets.${key}`, params);

type Money = (value: number) => string;

/** YYYY-MM, as the API takes it. */
export function toMonth(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function nextMonth(month: string): string {
  const [year, m] = month.split('-').map(Number);
  return m === 12 ? toMonth(year + 1, 1) : toMonth(year, m + 1);
}

/** "June 2026" in the app's language. */
export function monthName(month: string): string {
  const [year, m] = month.split('-').map(Number);
  return new Date(year, m - 1, 1)
    .toLocaleString(i18n.getLocale(), { month: 'long', year: 'numeric' });
}

/** "January", for a month too near to be mistaken. */
export function monthOnly(month: string): string {
  const [year, m] = month.split('-').map(Number);
  return new Date(year, m - 1, 1).toLocaleString(i18n.getLocale(), { month: 'long' });
}

/** "€100.00 a month", "€600.00 a year" or "no budget". */
export function budgetLabel(
  amount: number | null,
  period: BudgetPeriod,
  money: Money,
): string {
  if (!amount) return t('none');
  return t(period === 'YEARLY' ? 'a_year' : 'a_month', { amount: money(amount) });
}

/** A budget as one month's share, to add monthly and yearly ones together. */
export function perMonth(category: { budget?: number | null; budgetPeriod?: BudgetPeriod }): number {
  return (Number(category.budget) || 0) / (category.budgetPeriod === 'YEARLY' ? 12 : 1);
}

/**
 * The monthly plan. A subcategory inside a group with its own budget is already
 * covered by the group's.
 */
export function plannedPerMonth(
  categories: {
    id: string;
    parentId?: string | null;
    budget?: number | null;
    budgetPeriod?: BudgetPeriod;
  }[],
): number {
  const budgeted = new Set(categories.filter(c => perMonth(c) > 0).map(c => c.id));
  return categories
    .filter(c => !c.parentId || !budgeted.has(c.parentId))
    .reduce((sum, c) => sum + perMonth(c), 0);
}

/**
 * What a budget's figure includes beyond the plain amount, or null: that it is
 * for the whole year, what was carried into it, or how much of the period had
 * a budget at all.
 */
export function budgetNote(
  item: BudgetItem,
  report: Pick<BudgetReport, 'kind' | 'months'>,
  money: Money,
): string | null {
  if (item.period === 'YEARLY') return report.kind === 'month' ? t('this_year') : null;
  if (item.carry > 0) return t('carried_over', { amount: money(item.carry) });
  if (item.carry < 0) return t('overspent_before', { amount: money(-item.carry) });
  if (report.kind !== 'month' && item.budgetedMonths < report.months) {
    return t('months_of', { count: item.budgetedMonths, total: report.months });
  }
  return null;
}

/**
 * "of €80.00 + €150.00 carried over": the sum behind what there is to spend,
 * and what of the spending was exceptional.
 */
export function budgetHint(
  item: BudgetItem,
  report: Pick<BudgetReport, 'kind' | 'months'>,
  money: Money,
): string {
  const of = t('of_amount', { amount: money(item.budget) });
  const note = budgetNote(item, report, money);
  const sign = item.carry > 0 ? '+' : item.carry < 0 ? '−' : '·';
  return [note ? `${of} ${sign} ${note}` : of, spentNote(item, money)].filter(Boolean).join(' · ');
}

/** Share of the budget that is used, or null when there was nothing to use. */
export function usedPercent(item: Pick<BudgetItem, 'available' | 'spent'>): number | null {
  return item.available > 0 ? Math.round((item.spent / item.available) * 100) : null;
}

/** Bar width for a budget: full once it is over, whatever was available. */
export function budgetBarPercent(
  item: Pick<BudgetItem, 'available' | 'spent' | 'over'>,
): number {
  if (item.over) return 100;
  return item.available > 0 ? Math.min(100, (item.spent / item.available) * 100) : 0;
}
