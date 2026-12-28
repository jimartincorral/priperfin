/**
 * What a home, a car or another valuable is worth on a day: the last figure
 * typed in, moved by a yearly percentage when it has one. Pure.
 */
import { toCents, type Day } from '../monthly-balances/ledger';
import { daysBetween } from '../loans/loan-engine';

export interface AssetFacts {
  /** Per cent a year; null: it stays at the last figure. */
  yearlyChange: number | null;
  /** The first one is from the day it was the user's. */
  values: Array<{ day: Day; value: number }>;
}

/** In cents. Nothing before the first figure: it was not theirs yet. */
export function assetWorth(facts: AssetFacts, day: Day): number {
  let last: { day: Day; value: number } | null = null;
  for (const value of facts.values) {
    if (value.day <= day && (!last || value.day >= last.day)) last = value;
  }
  if (!last) return 0;
  const cents = toCents(last.value);
  if (!facts.yearlyChange) return cents;
  const years = daysBetween(last.day, day) / 365.25;
  return Math.round(cents * Math.pow(1 + facts.yearlyChange / 100, years));
}

export const firstDayOf = (facts: AssetFacts): Day | null =>
  facts.values.map((v) => v.day).sort()[0] ?? null;
