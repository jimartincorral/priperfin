import type { CategoryTrend, Investment, NetWorthHistory, SpendingTrends } from '../api/client';
import { i18n } from '../i18n/i18n';
import { daysBetween, money } from './recurring';

/** What the charts over time are made of. Months are YYYY-MM, days YYYY-MM-DD. */

export type TrendRange = '12' | '24' | 'all';
export const TREND_RANGES: TrendRange[] = ['12', '24', 'all'];

/**
 * The end of a list that the range shows: its complete months and the current
 * one, so that the current month has the same one a year earlier beside it.
 */
export function inRange<T>(list: T[], range: TrendRange): T[] {
  return range === 'all' ? list : list.slice(-(Number(range) + 1));
}

export interface Axis {
  lo: number;
  hi: number;
  ticks: number[];
}

/**
 * Round figures around the values. `fromZero` for bars, whose length is the
 * figure; a line that stays far from zero is shown closer up, or it is flat.
 */
export function axisFor(values: number[], fromZero: boolean): Axis {
  const max = Math.max(...values, 0);
  const min = Math.min(...values, max);
  const near = !fromZero && min > max / 2;
  const top = max || (min < 0 ? 0 : 1);
  const bottom = near ? min : Math.min(0, min);
  const raw = (top - bottom) / 4 || Math.abs(top) / 4 || 1;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw * 0.999) ?? raw;
  const first = Math.floor(bottom / step + 1e-9);
  const last = Math.max(first + 1, Math.ceil(top / step - 1e-9));
  const ticks = Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step);
  return { lo: ticks[0], hi: ticks[ticks.length - 1], ticks };
}

export interface MonthTick {
  index: number;
  label: string;
  /** A January, named by its year. */
  year: boolean;
}

/** As many month names as fit, always on the same months of the year. */
export function monthTicks(months: string[], width: number, room = 46): MonthTick[] {
  const fits = Math.max(1, Math.floor(width / room));
  const every = [1, 2, 3, 6, 12].find((n) => months.length / n <= fits) ?? 12 * Math.ceil(months.length / 12 / fits);
  return months.flatMap((month, index) => {
    const [year, m] = month.split('-').map(Number);
    if (every <= 12 ? (m - 1) % every !== 0 : m !== 1 || year % (every / 12) !== 0) return [];
    const label = m === 1
      ? String(year)
      : new Date(year, m - 1, 1).toLocaleString(i18n.getLocale(), { month: 'short' }).replace('.', '');
    return [{ index, label, year: m === 1 }];
  });
}

/** As many years as fit, for a chart with one point a year; round ones. */
export function yearTicks(years: string[], width: number, room = 46): MonthTick[] {
  const fits = Math.max(1, Math.floor(width / room));
  const every = [1, 2, 5, 10, 20].find((n) => years.length / n <= fits) ?? 50;
  return years.flatMap((label, index) => (Number(label) % every === 0 ? [{ index, label, year: false }] : []));
}

const mean = (list: number[]) => list.reduce((sum, n) => sum + n, 0) / list.length;

/** Per complete month; the last one is still running. Null before there is any. */
export function monthlyAverage(spent: number[]): number | null {
  return spent.length > 1 ? mean(spent.slice(0, -1)) : null;
}

/** How many months count as "lately". */
const LATELY = 3;

/** The last three complete months against the ones before them. */
export function recentChange(spent: number[]): { recent: number; before: number; percent: number | null } | null {
  const complete = spent.slice(0, -1);
  if (complete.length < LATELY * 2) return null;
  const recent = mean(complete.slice(-LATELY));
  const before = mean(complete.slice(0, -LATELY));
  return { recent, before, percent: before > 0 ? Math.round((recent / before - 1) * 100) : null };
}

/** The ids of the two rows that are not a category. */
export const ALL_SPENDING = 'all';
export const NO_CATEGORY = 'uncategorized';

export interface SpendingRow {
  id: string;
  name: string;
  icon: string;
  spent: number[];
  /** `spent` without what was exceptional: what averages are made of. */
  usual: number[];
  /** What of `spent` was exceptional; below zero for a refund. */
  exceptional: number[];
  budgets: CategoryTrend['budgets'];
  /** Below the group it belongs to. */
  child: boolean;
  average: number;
}

/**
 * All spending, then the groups by what they usually cost. The subcategories
 * of a group are listed while it, or one of them, is selected.
 */
export function spendingRows(data: SpendingTrends, range: TrendRange, selected: string): SpendingRow[] {
  const row = (
    id: string, name: string, icon: string, all: number[], apart: number[], budgets: CategoryTrend['budgets'], child = false,
  ): SpendingRow => {
    const spent = inRange(all, range);
    const exceptional = inRange(apart, range);
    const usual = spent.map((n, i) => Math.round((n - (exceptional[i] ?? 0)) * 100) / 100);
    return {
      id, name, icon, spent, usual, exceptional, budgets: inRange(budgets, range), child,
      average: monthlyAverage(usual) ?? usual[usual.length - 1] ?? 0,
    };
  };
  const byAverage = (a: SpendingRow, b: SpendingRow) => b.average - a.average || a.name.localeCompare(b.name);
  const of = (c: CategoryTrend, child = false) => row(c.id, c.name, c.icon, c.spent, c.exceptional, c.budgets, child);
  const spentIn = (r: SpendingRow) => r.spent.some((n) => n !== 0);

  const known = new Set(data.categories.map((c) => c.id));
  const isTop = (c: CategoryTrend) => !c.parentId || !known.has(c.parentId);
  const open = data.categories.find((c) => c.id === selected);
  const openGroup = open && (isTop(open) ? open.id : open.parentId);

  const top = data.categories.filter(isTop).map((c) => of(c));
  if (data.uncategorized.some((n) => n !== 0)) {
    top.push(row(NO_CATEGORY, i18n.t('common.uncategorized'), '❔', data.uncategorized, data.uncategorizedExceptional, []));
  }
  return [
    row(ALL_SPENDING, i18n.t('trends.all_spending'), '', data.total, data.totalExceptional, []),
    ...top
      .filter((r) => spentIn(r) || r.id === openGroup)
      .sort(byAverage)
      .flatMap((r) => r.id === openGroup
        ? [r, ...data.categories.filter((c) => c.parentId === r.id).map((c) => of(c, true))
            .filter((c) => spentIn(c) || c.id === selected).sort(byAverage)]
        : [r]),
  ];
}

/** What the average of a row leaves out, over its complete months. */
export const leftOutOf = (row: Pick<SpendingRow, 'exceptional'>): number =>
  Math.round(row.exceptional.slice(0, -1).reduce((sum, n) => sum + Math.abs(n), 0) * 100) / 100;

/** Everything, or without what cannot be spent soon: home, valuables and loans. */
export type NetWorthScope = 'all' | 'money';

/** The history the range shows, with what changed over it. */
export function netWorthInRange(data: NetWorthHistory, range: TrendRange, scope: NetWorthScope = 'all') {
  const points = inRange(data.points, range).map((p) => scope === 'all'
    ? p
    : { ...p, total: Math.round((p.total - p.assets - p.loans) * 100) / 100, assets: 0, loans: 0 });
  const first = points[0];
  const now = points[points.length - 1];
  return { points, first, now, change: now && first ? Math.round((now.total - first.total) * 100) / 100 : 0 };
}

/** A typed-in value older than this is worth looking up again. */
const STALE_DAYS = 35;

/** Days since the value was typed in, once that is too long ago; null while it is fine. */
export function staleDays(investment: Pick<Investment, 'valuedOn' | 'worth'>, today: string): number | null {
  if (!investment.valuedOn || investment.worth === 0) return null;
  const days = daysBetween(investment.valuedOn, today);
  return days > STALE_DAYS ? days : null;
}

/** A figure that can be owed or lost: "−€12.00". */
export function signedMoney(value: number): string {
  return `${value < 0 ? '−' : ''}${money(value)}`;
}

/** A gain or a change: "+€12.00", "−€12.00". */
export function difference(value: number): string {
  return `${value > 0 ? '+' : ''}${signedMoney(value)}`;
}

/** What an investment has done with the money put into it. */
export function investmentResult(investment: Investment): string {
  const t = (key: string, params?: Record<string, string | number>) => i18n.t(`investments.${key}`, params);
  const { putIn, gain, gainRate, worth, payments, openingAmount } = investment;
  if (putIn > 0) {
    if (gain === 0) return t('own_only', { amount: money(putIn) });
    const percent = gainRate === null
      ? ''
      : ` (${Math.abs(gainRate).toLocaleString(i18n.getLocale(), { style: 'percent', maximumFractionDigits: 1 })})`;
    return t(gain > 0 ? 'own_gain' : 'own_loss', { amount: money(putIn), gain: `${money(gain)}${percent}` });
  }
  if (payments.length || openingAmount) return t('own_back', { gain: difference(gain) });
  return t(worth > 0 ? 'own_unknown' : 'own_nothing');
}
