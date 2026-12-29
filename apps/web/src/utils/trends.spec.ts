import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Investment, SpendingTrends } from '../api/client';
import { i18n } from '../i18n/i18n';
import {
  axisFor,
  inRange,
  investmentResult,
  leftOutOf,
  monthlyAverage,
  monthTicks,
  netWorthInRange,
  recentChange,
  spendingRows,
  staleDays,
  yearTicks,
} from './trends';

const months = (from: string, count: number) => {
  const [y, m] = from.split('-').map(Number);
  return Array.from({ length: count }, (_, i) => new Date(Date.UTC(y, m - 1 + i, 1)).toISOString().slice(0, 7));
};

beforeEach(() => {
  i18n.setLocale('en');
  localStorage.setItem('priperfin_currency', 'EUR');
});
afterEach(() => {
  i18n.setLocale('en');
  localStorage.removeItem('priperfin_currency');
});

describe('axisFor', () => {
  it('starts bars at zero and ends on a round figure', () => {
    expect(axisFor([420, 1310, 980], true)).toEqual({ lo: 0, hi: 1500, ticks: [0, 500, 1000, 1500] });
  });

  it('shows a line that stays far from zero closer up', () => {
    const { lo, hi, ticks } = axisFor([21_000, 23_900], false);
    expect([lo, hi]).toEqual([21_000, 24_000]);
    expect(ticks).toContain(22_000);
    expect(axisFor([2_000, 23_900], false).lo).toBe(0);
  });

  it('makes room for what is below zero', () => {
    const { lo, hi, ticks } = axisFor([-300, 900], true);
    expect(lo).toBeLessThanOrEqual(-300);
    expect(hi).toBeGreaterThanOrEqual(900);
    expect(ticks).toContain(0);
  });

  it.each([[[0]], [[0, 0]], [[5000]], [[-20]], [[0.4, 0.1]], [[]]])('has an axis for %j', (values) => {
    for (const fromZero of [true, false]) {
      const { lo, hi, ticks } = axisFor(values as number[], fromZero);
      expect(hi).toBeGreaterThan(lo);
      expect(ticks.every(Number.isFinite)).toBe(true);
      expect(ticks.length).toBeLessThanOrEqual(8);
      for (const v of values as number[]) expect(v >= lo && v <= hi).toBe(true);
    }
  });
});

describe('monthTicks', () => {
  it('names every month when there is room, and January by its year', () => {
    const ticks = monthTicks(months('2025-11', 4), 400);
    expect(ticks.map((t) => t.label)).toEqual(['Nov', 'Dec', '2026', 'Feb']);
    expect(ticks[2].year).toBe(true);
  });

  it('skips evenly and always keeps the years', () => {
    const ticks = monthTicks(months('2024-12', 25), 330);
    expect(ticks.map((t) => t.label)).toEqual(['2025', 'Jul', '2026', 'Jul']);
  });

  it('does not crowd twenty years', () => {
    const ticks = monthTicks(months('2007-01', 240), 300);
    expect(ticks.length).toBeLessThanOrEqual(7);
    expect(ticks.every((t) => t.year)).toBe(true);
  });
});

describe('averages', () => {
  it('leave out the month that is still running', () => {
    expect(monthlyAverage([100, 200, 5])).toBe(150);
    expect(monthlyAverage([5])).toBeNull();
  });

  it('compare the last three complete months with the ones before', () => {
    expect(recentChange([100, 100, 100, 150, 150, 150, 9])).toEqual({ recent: 150, before: 100, percent: 50 });
    expect(recentChange([100, 100, 150, 150, 150, 9])).toBeNull();
    expect(recentChange([0, 0, 0, 10, 10, 10, 9])?.percent).toBeNull();
  });

  it('the range keeps the same month of a year earlier', () => {
    const all = months('2024-01', 36);
    expect(inRange(all, '12')).toEqual(all.slice(-13));
    expect(inRange(all, '24')).toHaveLength(25);
    expect(inRange(all, 'all')).toBe(all);
    expect(inRange(all.slice(0, 3), '12')).toHaveLength(3);
  });
});

describe('spendingRows', () => {
  const category = (id: string, spent: number[], parentId: string | null = null, exceptional = [0, 0, 0]) =>
    ({ id, name: id, icon: '', color: null, parentId, spent, exceptional, budgets: [] });
  const data = (extra: Partial<SpendingTrends> = {}): SpendingTrends => ({
    months: ['2026-01', '2026-02', '2026-03'],
    total: [60, 80, 10],
    totalExceptional: [0, 0, 0],
    uncategorized: [0, 0, 0],
    uncategorizedExceptional: [0, 0, 0],
    categories: [
      category('fun', [10, 10, 0]),
      category('food', [50, 70, 10]),
      category('out', [5, 5, 0], 'food'),
      category('market', [45, 65, 10], 'food'),
      category('old', [0, 0, 0]),
    ],
    ...extra,
  });
  const ids = (selected: string, d = data()) => spendingRows(d, '12', selected).map((r) => r.id);

  it('lists the groups by what they cost, without what nothing was spent on', () => {
    expect(ids('all')).toEqual(['all', 'food', 'fun']);
  });

  it('opens the group that is selected, or the one a selected subcategory is in', () => {
    expect(ids('food')).toEqual(['all', 'food', 'market', 'out', 'fun']);
    expect(ids('out')).toEqual(['all', 'food', 'market', 'out', 'fun']);
  });

  it('adds what has no category, when there is any', () => {
    expect(ids('all', data({ uncategorized: [20, 20, 0] }))).toEqual(['all', 'food', 'uncategorized', 'fun']);
  });

  it('gives the average of the complete months', () => {
    expect(spendingRows(data(), '12', 'all')[1].average).toBe(60);
  });

  it('leaves what was exceptional out of the average and the order, not out of the months', () => {
    const d = data({ totalExceptional: [0, 900, 50] });
    d.total = [60, 980, 60];
    d.categories[0] = category('fun', [10, 910, 50], null, [0, 900, 50]);
    const [all, food, fun] = spendingRows(d, '12', 'all');
    expect([all.average, food.id, fun.average]).toEqual([70, 'food', 10]);
    expect(fun.spent).toEqual([10, 910, 50]);
    expect(fun.usual).toEqual([10, 10, 0]);
    // The current month is not in the average, so nothing was left out of it there
    expect(leftOutOf(fun)).toBe(900);
    expect(leftOutOf(food)).toBe(0);
  });

  it('keeps a subcategory whose group is not there', () => {
    const d = data();
    d.categories = [category('lost', [1, 1, 1], 'gone')];
    expect(ids('all', d)).toEqual(['all', 'lost']);
  });
});

it('says how net worth changed over the range', () => {
  const point = (day: string, total: number) => ({ day, total, accounts: total, cards: 0, other: 0, investments: 0 });
  const points = months('2025-01', 24).map((m, i) => point(`${m}-28`, 1000 + i * 10.1));
  const { first, now, change, points: shown } = netWorthInRange({ points, parts: [] }, '12');
  expect(shown).toHaveLength(13);
  expect([first.day, now.day]).toEqual(['2025-12-28', '2026-12-28']);
  expect(change).toBe(121.2);
});

it('can leave out what cannot be spent soon', () => {
  const point = (day: string, accounts: number, assets: number, loans: number) =>
    ({ day, total: accounts + assets + loans, accounts, cards: 0, investments: 0, assets, loans, other: 0 });
  const data = { points: [point('2026-11-30', 1000, 150000, -100000), point('2026-12-28', 1100.5, 150000, -99000)], parts: [] };
  expect(netWorthInRange(data, '12', 'all').now.total).toBe(52100.5);
  const money = netWorthInRange(data, '12', 'money');
  expect([money.now.total, money.change, money.now.assets, money.now.loans]).toEqual([1100.5, 100.5, 0, 0]);
});

it('puts only round years under a chart that has no room for all', () => {
  const years = Array.from({ length: 25 }, (_, i) => String(2024 + i));
  expect(yearTicks(years, 1300).map((tick) => tick.label)).toEqual(years);
  expect(yearTicks(years, 300).map((tick) => tick.label)).toEqual(['2025', '2030', '2035', '2040', '2045']);
});

describe('investments', () => {
  const investment = (extra: Partial<Investment>): Investment => ({
    id: 'i', name: 'Fund', openingAmount: 0, openingDay: null, worth: 0, putIn: 0, gain: 0, gainRate: null,
    valuedOn: null, values: [], payments: [], likely: [], ...extra,
  });
  const payment = { id: 'p', day: '2026-01-01', amount: -1, description: '', accountName: null };

  it('tell a gain from a loss, and both from what is not known', () => {
    const say = (extra: Partial<Investment>) => investmentResult(investment(extra));
    expect(say({ putIn: 4500, worth: 4615.2, gain: 115.2, gainRate: 0.0256, payments: [payment] }))
      .toBe('You put in €4,500.00 and have gained €115.20 (2.6%).');
    expect(say({ putIn: 1200, worth: 1000, gain: -200, gainRate: -1 / 6 })).toBe('You put in €1,200.00 and have lost €200.00 (16.7%).');
    expect(say({ putIn: 100, worth: 100 })).toBe('You put in €100.00.');
    // No purchase is known, so the whole value is not a gain
    expect(say({ worth: 4600, gain: 4600 })).toContain('not known yet');
    expect(say({ putIn: -500, gain: 500, payments: [payment] })).toContain('+€500.00');
    expect(say({})).toBe('Nothing put in yet.');
  });

  it('writes the percentage as each language does', () => {
    i18n.setLocale('es');
    expect(investmentResult(investment({ putIn: 4500, worth: 4615.2, gain: 115.2, gainRate: 0.0256 }))).toMatch(/2,6\s%/);
  });

  it('ask for a new value after five weeks, unless it is all sold', () => {
    const held = (valuedOn: string | null, worth = 10) => staleDays({ valuedOn, worth }, '2026-12-28');
    expect(held('2026-11-23')).toBeNull();
    expect(held('2026-11-22')).toBe(36);
    expect(held('2026-01-01', 0)).toBeNull();
    expect(held(null)).toBeNull();
  });
});
