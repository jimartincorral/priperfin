import type { GoalForecast, SavingsPace, SavingsPot } from '../api/client';
import { i18n } from '../i18n/i18n';
import { currencySymbol, getStoredCurrency } from './currency';
import { sourcesText } from './savings';

/** How what the user really saves reads, and what it means for each goal. */

const t = (key: string, params?: Record<string, string | number>) => i18n.t(`pace.${key}`, params);

/** An average is no exact figure, so without cents. */
export const whole = (value: number) =>
  `${value < 0 ? '−' : ''}${currencySymbol(getStoredCurrency())}${Math.abs(value).toLocaleString(i18n.getLocale(), {
    maximumFractionDigits: 0,
  })}`;

/** "June 2026", or "Jun 2026" where there is little room. */
export function monthName(month: string, size: 'long' | 'short' = 'long', year = true): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(i18n.getLocale(), {
    month: size,
    ...(year && { year: 'numeric' }),
    timeZone: 'UTC',
  });
}

export function paceTitle(monthly: number): string {
  const rounded = Math.round(monthly);
  if (!rounded) return t('nothing');
  return t(rounded > 0 ? 'saves' : 'takes', { amount: whole(Math.abs(rounded)) });
}

/** Where the average comes from. */
export function paceBasis({ months }: Pick<SavingsPace, 'months'>, pot: Pick<SavingsPot, 'options'>): string {
  const [from, to] = [months[0].month, months[months.length - 1].month];
  return t('basis', {
    sources: sourcesText(pot),
    from: monthName(from, 'long', from.slice(0, 4) !== to.slice(0, 4)),
    to: monthName(to),
  });
}

/** What it means for the goals together. Null when all of them are full. */
export function paceVerdict({ goals, enough }: Pick<SavingsPace, 'goals' | 'enough'>): { text: string; missed: boolean } | null {
  if (!goals.length) return null;
  const count = goals.filter((g) => g.missed).length;
  if (!count) {
    // One without a date is not missed when it never fills, but nor is it in time
    return goals.some((g) => !g.full) ? null : { text: t('in_time'), missed: false };
  }
  const text = t(count === 1 ? 'missed_one' : 'missed', { count });
  return {
    text: enough === null ? text : `${text} ${t('enough', { amount: whole(Math.ceil(enough)) })}`,
    missed: true,
  };
}

/** On a goal: when it is full, or what will be missing. */
export function forecastText({ ready, full, late, short }: GoalForecast): string {
  if (ready) return t('ready');
  if (short > 0) return t('short', { amount: whole(Math.ceil(short)) });
  if (!full) return t('never');
  const month = monthName(full);
  if (!late) return t('full', { month });
  return t(late === 1 ? 'late_one' : 'late', { month, count: late });
}
