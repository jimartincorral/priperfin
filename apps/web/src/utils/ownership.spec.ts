import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AssetCost, AssetCosts, CostPart, CostYear } from '../api/client';
import { i18n } from '../i18n/i18n';
import {
  basisText, choiceFor, costLine, costRows, costsLink, fuelRows, inOrder, inputFor, monthsLabel, namesText, yearLabel, yearText,
} from './ownership';

const year = (over: Partial<CostYear> = {}): CostYear => ({
  from: '2025-12-01', to: '2026-11-30', months: 12, total: 4800, perMonth: 400, lost: 0, gained: 0, ...over,
});
const part = (over: Partial<CostPart> = {}): CostPart => ({
  kind: 'category', id: 'petrol', name: 'Petrol', icon: '⛽', amount: 1200, payments: [], ...over,
});
const asset = (over: Partial<AssetCost> = {}): AssetCost => ({
  id: 'car', name: 'Car', kind: 'CAR', since: '2024-01-05', soldOn: null, chosen: true, changes: true,
  year: { ...year(), paidPerMonth: 300, parts: [part()] }, years: [], readings: [], km: null, asks: [],
  likely: { categoryIds: [], recurringIds: [], fuelIds: [] }, ...over,
});
const cat = (id: string, parentId: string | null, own: number, over: object = {}) =>
  ({ id, name: id, icon: '', parentId, assetId: null as string | null, isFuel: false, own, ...over });
const costs = (over: Partial<AssetCosts> = {}): AssetCosts => ({
  assets: [], loans: [],
  categories: [cat('transport', null, 0), cat('petrol', 'transport', 120), cat('bus', 'transport', 20), cat('food', null, 400)],
  bills: [
    { id: 'small', name: 'Small', ended: false, assetId: null, monthly: 10 },
    { id: 'insurance', name: 'Insurance', ended: false, assetId: null, monthly: 45 },
    { id: 'old', name: 'Old', ended: true, assetId: null, monthly: 0 },
  ],
  ...over,
});

beforeEach(() => {
  localStorage.setItem('priperfin_currency', 'EUR');
  i18n.setLocale('en');
});
afterEach(() => localStorage.removeItem('priperfin_currency'));

describe('what a home or car costs, in words', () => {
  it('says which months it is about, and whether lost value is in it', () => {
    expect(basisText(year())).toBe('What you spent on it, on average from December 2025 to November 2026.');
    expect(basisText(year({ from: '2026-01-01', lost: 5 })))
      .toBe('What you spent on it and what it lost in value, on average from January to November 2026.');
    expect(basisText(year({ from: '2026-11-10', months: 0.7 }))).toBe('What you spent on it in November 2026.');
    expect(monthsLabel(12)).toBe('In these 12 months');
    expect(monthsLabel(0.4)).toBe('In this month');
  });

  it('names a year by how much of it is known', () => {
    expect(yearLabel(year({ from: '2025-01-01', to: '2025-12-31' }), '2026-12-28')).toBe('2025');
    expect(yearLabel(year({ from: '2026-01-01', to: '2026-12-28' }), '2026-12-28')).toBe('2026 so far');
    expect(yearLabel(year({ from: '2025-10-01', to: '2025-12-31', months: 3 }), '2026-12-28')).toBe('2025, 3 months');
    expect(yearLabel(year({ from: '2026-01-01', to: '2026-01-20', months: 0.6 }), '2026-12-28')).toBe('2026, 1 month');
  });

  it('gives a figure per month only for a whole year', () => {
    expect(yearText(year({ lost: 2000 }))).toBe('€400 a month · €2,000 of it lost value');
    expect(yearText(year({ months: 3, gained: 900 }))).toBe('gained €900 in value');
  });

  it('lists what it consists of, the dearest first and lost value among it', () => {
    const rows = costRows({
      ...year({ lost: 2400 }), paidPerMonth: 0,
      parts: [part(), part({ kind: 'loan', id: 'l', name: 'Car loan', amount: 600 }), part({ kind: 'none', id: null, name: null, amount: -10 })],
    });
    expect(rows.map((r) => [r.name, r.perMonth, r.share])).toEqual([
      ['Value it lost', 200, 1],
      ['Petrol', 100, 0.5],
      ['Car loan: interest', 50, 0.25],
      ['Without a category', -10 / 12, 0],
    ]);
    // A share of nothing is no bar at all
    expect(costRows({ ...year(), paidPerMonth: 0, parts: [part({ amount: -5 })] })[0].share).toBe(0);
  });

  it('says a cost in a list only when something is known to belong to it', () => {
    expect(costLine(asset())).toBe('It costs you about €400 a month');
    expect(costLine(asset({ year: { ...year({ lost: 90 }), paidPerMonth: 0, parts: [] } }))).toBeNull();
    expect(costLine(asset({ year: null }))).toBeNull();
    expect(costLine(undefined)).toBeNull();
  });

  it('names a few and counts the rest', () => {
    expect(namesText(['Petrol'])).toBe('Petrol');
    expect(namesText(['Petrol', 'Garage'])).toBe('Petrol and Garage');
    expect(namesText(['A', 'B', 'C', 'D'])).toBe('A, B, C and D');
    expect(namesText(['A', 'B', 'C', 'D', 'E'])).toBe('A, B, C and 2 more');
  });

  it('puts homes first and what was sold last', () => {
    const list = [
      asset({ id: 'sold', kind: 'HOME', soldOn: '2025-01-01' }), asset({ id: 'ring', kind: 'OTHER' }), asset(), asset({ id: 'flat', kind: 'HOME' }),
    ];
    expect(inOrder(list).map((a) => a.id)).toEqual(['flat', 'car', 'ring', 'sold']);
    expect(costsLink('a b', true)).toBe('ownership?id=a+b&choose=1');
  });
});

describe('choosing what belongs to it', () => {
  const likely = { categoryIds: ['petrol'], recurringIds: ['insurance'], fuelIds: ['petrol'] };

  it('ticks the likely ones the first time only', () => {
    const first = choiceFor(costs(), asset({ chosen: false, likely }));
    expect([[...first.categoryIds], [...first.recurringIds], [...first.fuelIds]]).toEqual([['petrol'], ['insurance'], ['petrol']]);

    const later = choiceFor(costs({ categories: [cat('bus', null, 20, { assetId: 'car' }), cat('petrol', null, 120)] }), asset({ likely }));
    expect([...later.categoryIds]).toEqual(['bus']);
    expect(later.recurringIds.size + later.fuelIds.size).toBe(0);
    expect(later.suggested.has('petrol')).toBe(true);
  });

  it('lists the dearest first, a group with all that is in it, and no bill that ended', () => {
    const { groups, bills } = choiceFor(costs(), asset());
    expect(groups.map((g) => [g.name, g.monthly])).toEqual([['food', 400], ['transport', 140]]);
    expect(bills.map((b) => b.id)).toEqual(['insurance', 'small']);
    // One that ended stays while it counts, or saving would take it away unseen
    const mine = costs();
    mine.bills[2].assetId = 'car';
    expect(choiceFor(mine, asset()).bills.map((b) => b.id)).toContain('old');
  });

  it('asks about fuel only among what is ticked, and saves no other', () => {
    const { groups } = choiceFor(costs(), asset());
    expect(fuelRows(groups, new Set(['petrol', 'food'])).map((r) => r.name)).toEqual(['food', 'petrol']);
    expect(inputFor(new Set(['petrol']), new Set(['insurance']), new Set(['petrol', 'food'])))
      .toEqual({ categoryIds: ['petrol'], recurringIds: ['insurance'], fuelIds: ['petrol'] });
  });
});
