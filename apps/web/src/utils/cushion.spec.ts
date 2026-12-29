import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Cushion, CushionCategory } from '../api/client';
import { i18n } from '../i18n/i18n';
import { basisText, essentialCost, essentialGroups, goalAmount, goalSource, goalText, groupTicked, monthsText, tickEssential } from './cushion';

const category = (id: string, own: number, over: Partial<CushionCategory> = {}): CushionCategory =>
  ({ id, name: id, icon: '', parentId: null, isEssential: false, own, monthly: own, ...over });
const categories = [
  category('fun', 100),
  category('food', 450, { monthly: 570 }),
  category('cafes', 120, { parentId: 'food' }),
  category('snacks', 0, { parentId: 'food' }),
  category('home', 0, { monthly: 900 }),
  category('rent', 700, { parentId: 'home' }),
  category('power', 200, { parentId: 'home' }),
  category('old', 0),
];
const cushion = (over: Partial<Cushion> = {}): Cushion => ({
  source: 'followed', savings: 9000.75, monthly: { all: 1500.5, essential: 1000 }, from: '2026-01', to: '2026-12',
  knownFrom: '2026-02', points: [], categories, loans: 300, goal: null, ...over,
});

beforeEach(() => {
  i18n.setLocale('en');
  localStorage.setItem('priperfin_currency', 'EUR');
});
afterEach(() => localStorage.clear());

describe('monthsText', () => {
  it.each([[0, '0 months'], [1, '1 month'], [7.4, '7.4 months'], [23.9, '23.9 months'], [38.7, '38 months']])('%s: %s', (months, expected) => {
    expect(monthsText(months)).toBe(expected);
  });

  it('writes the decimal as the language does', () => {
    i18n.setLocale('es');
    expect(monthsText(7.4)).toBe('7,4 meses');
    expect(monthsText(1)).toBe('1 mes');
  });
});

describe('the goal', () => {
  it('needs whole units, for the chosen months and cost', () => {
    expect(goalAmount(cushion(), 6, false)).toBe(9003);
    expect(goalAmount(cushion(), 6, true)).toBe(6000);
    expect(goalAmount(cushion(), 0, true)).toBeNull();
    expect(goalAmount(cushion({ monthly: { all: 1500, essential: null } }), 6, true)).toBeNull();
  });

  it('is put in words only when there is one with an amount', () => {
    expect(goalText(cushion())).toBeNull();
    expect(goalText(cushion({ goal: { id: 'g', months: 6, essential: true } }))).toBe('Your goal: 6 months of the essentials, €6,000.');
    expect(goalText(cushion({ goal: { id: 'g', months: 1, essential: false } }))).toBe('Your goal: 1 month of what you spend, €1,501.');
    expect(goalText(cushion({ goal: { id: 'g', months: 6, essential: false }, monthly: { all: null, essential: null } }))).toBeNull();
  });
});

describe('basisText', () => {
  it('names the year once when both months are in it, and never rounds the savings up', () => {
    expect(basisText(cushion())).toContain('From the €9,000 in your savings and what you spent on average from January to December 2026.');
    expect(basisText(cushion({ from: '2025-12', to: '2026-11' }))).toContain('from December 2025 to November 2026');
  });
});

describe('the essentials', () => {
  const group = (id: string) => essentialGroups(categories).find((g) => g.id === id)!;
  const sorted = (chosen: Set<string>) => [...chosen].sort();

  it('lists what cost something, dearest first, and what a group has of its own', () => {
    expect(essentialGroups(categories).map((g) => [g.id, g.monthly, g.rows.map((r) => [r.name, r.monthly])])).toEqual([
      ['home', 900, [['rent', 700], ['power', 200]]],
      ['food', 570, [[null, 450], ['cafes', 120]]],
      ['fun', 100, []],
    ]);
  });

  it('keeps showing a ticked one that cost nothing', () => {
    expect(essentialGroups([category('old', 0, { isEssential: true })]).map((g) => g.id)).toEqual(['old']);
  });

  it('ticks all of a group at once, also what is not listed, and takes it off again', () => {
    const chosen = tickEssential(group('food'), new Set(['fun']), null, true);
    expect(sorted(chosen)).toEqual(['cafes', 'food', 'fun', 'snacks']);
    expect(groupTicked(group('food'), chosen)).toBe('all');
    expect(essentialCost(categories, chosen, 300)).toBe(970);
    expect([...tickEssential(group('food'), chosen, null, false)]).toEqual(['fun']);
  });

  it('leaves the rest of the group ticked without one of its subcategories', () => {
    const all = tickEssential(group('food'), new Set(), null, true);
    const chosen = tickEssential(group('food'), all, 'cafes', false);
    expect([...chosen]).toEqual(['food']);
    expect(groupTicked(group('food'), chosen)).toBe('some');
    expect(essentialCost(categories, chosen, 0)).toBe(450);
    expect(sorted(tickEssential(group('food'), chosen, 'cafes', true))).toEqual(sorted(all));
  });

  it('counts the group itself as ticked once all it consists of is', () => {
    const rent = tickEssential(group('home'), new Set(), 'rent', true);
    expect([...rent]).toEqual(['rent']);
    const both = tickEssential(group('home'), rent, 'power', true);
    expect(sorted(both)).toEqual(['home', 'power', 'rent']);
    expect(essentialCost(categories, both, 0)).toBe(900);
    expect(groupTicked(group('home'), new Set())).toBe('none');
    expect([...rent]).toEqual(['rent']);
  });
});

describe('goalSource', () => {
  const follows = { kind: 'loan' as const, id: 'l1', name: 'Car', over: false };

  it('is nothing for a goal the user sets', () => {
    expect(goalSource({ follows: null, cushionMonths: null, cushionEssential: false })).toBeNull();
    expect(goalSource({})).toBeNull();
  });

  it('says what a payment or the cushion sets, and where to look', () => {
    expect(goalSource({ follows, cushionMonths: null })).toMatchObject({ tag: 'Last payment', link: 'loans?loan=l1', open: 'Open the loan' });
    expect(goalSource({ follows: null, cushionMonths: 3, cushionEssential: false })).toMatchObject({
      tag: 'Cushion: 3 months',
      text: 'Its amount is 3 months of what you spend, and changes with it.',
      link: 'reports?view=time',
    });
  });
});
