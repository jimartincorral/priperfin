import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { RulePart, RulePartKind } from '../api/client';
import { i18n } from '../i18n/i18n';
import {
  canBeRule, categoryGroups, conditionsFor, emptyRow, fill, isComplete, kindsOf, leftOver, openRow, partsOf, partsProblem,
  partsText, percentOf, ruleName, splitsOf, splitsText, startRows, type Row,
} from './divisions';

const categories = [
  { id: 'mobile', name: 'Mobile', type: 'EXPENSE' },
  { id: 'internet', name: 'Internet', type: 'EXPENSE' },
  { id: 'salary', name: 'Salary', type: 'INCOME' },
  { id: 'trip', name: 'Trip', type: 'GOAL' },
];
const part = (kind: RulePartKind, value: number | null, categoryId: string): RulePart =>
  ({ kind, value, categoryId, costObjectId: null, description: null });
const row = (amount: string, categoryId = '', over: Partial<Row> = {}): Row =>
  ({ ...emptyRow(), amount, typed: true, categoryId, ...over });
const split = (amount: number | string, categoryId: string | null) =>
  ({ amount: amount as number, categoryId, costObjectId: null, description: null, exceptional: false });
const amounts = (rows: Row[]) => rows.map((r) => r.amount);

describe('dividing a payment', () => {
  beforeEach(() => {
    i18n.setLocale('en');
    localStorage.setItem('priperfin_currency', 'EUR');
  });
  afterEach(() => localStorage.removeItem('priperfin_currency'));

  it('starts with all of it in its own category, and one part to fill in', () => {
    const rows = startRows({ amount: '-65.00', categoryId: 'mobile' }, null);
    expect(rows.map((r) => [r.amount, r.categoryId])).toEqual([['65', 'mobile'], ['', '']]);
    expect(isComplete(rows, -65)).toBe(false);
  });

  it('gives what is left to the part the user did not say', () => {
    let rows = startRows({ amount: -65, categoryId: 'internet' }, null);
    rows = fill(rows.map((r, i) => (i === 1 ? { ...r, amount: '30', typed: true } : r)), -65);
    expect(amounts(rows)).toEqual(['35', '30']);
    expect(isComplete(rows, -65)).toBe(true);
    // The other way round, the second one takes it
    rows = startRows({ amount: -65, categoryId: 'internet' }, null);
    rows = fill(rows.map((r, i) => (i === 0 ? { ...r, amount: '30', typed: true } : r)), -65);
    expect(amounts(rows)).toEqual(['30', '35']);
    expect(openRow(rows)).toBe(1);
  });

  it('says what is missing or too much once every part was said', () => {
    expect(leftOver([row('30'), row('30')], -65)).toBe(500);
    expect(leftOver([row('30'), row('40')], -65)).toBe(-500);
    // More than there is leaves nothing for the open one
    const rows = fill([row('70'), row('', '', { typed: false })], -65);
    expect(amounts(rows)).toEqual(['70', '']);
    expect(leftOver(rows, -65)).toBe(-500);
    expect(isComplete(rows, -65)).toBe(false);
  });

  it('shows how it is divided now, amounts from the server as text; the largest gives and takes', () => {
    const rows = startRows({ amount: '-65', splits: [split('-30.00', 'mobile'), split('-35.00', 'internet')] }, null);
    expect(amounts(rows)).toEqual(['30', '35']);
    expect(openRow(rows)).toBe(1);
    expect(splitsOf(rows, -65)).toEqual([split(-30, 'mobile'), split(-35, 'internet')]);
  });

  it('gives the mark of the whole payment to each part, and keeps that of a part', () => {
    const marks = (rows: Row[]) => rows.map((r) => r.exceptional);
    expect(marks(startRows({ amount: -65, exceptional: true }, null))).toEqual([true, true]);
    const parts = [part('AMOUNT', 30, 'mobile'), part('REST', null, 'internet')];
    expect(marks(startRows({ amount: -20, exceptional: true }, { parts, splits: null }))).toEqual([true, true]);
    expect(marks(startRows({ amount: -65, exceptional: true }, { parts, splits: [split(-30, 'mobile'), split(-35, 'internet')] }))).toEqual([true, true]);
    const rows = startRows({ amount: -65, splits: [split(-30, 'mobile'), { ...split(-35, 'internet'), exceptional: true }] }, null);
    expect(marks(rows)).toEqual([false, true]);
    expect(splitsOf(rows, -65).map((s) => s.exceptional)).toEqual([false, true]);
  });

  it('keeps a discount as the part that goes the other way', () => {
    const rows = startRows({ amount: -50, splits: [split(-55, 'mobile'), split(5, 'internet')] }, null);
    expect(amounts(rows)).toEqual(['55', '-5']);
    expect(isComplete(rows, -50)).toBe(true);
    expect(canBeRule(rows)).toBe(false);
    expect(splitsOf(rows, -50)[1].amount).toBe(5);
  });

  it('starts as its rule says, and with its categories where the amounts do not fit', () => {
    const parts = [part('AMOUNT', 30, 'mobile'), part('REST', null, 'internet')];
    const said = startRows({ amount: -140, categoryId: 'x' }, { parts, splits: [split(-30, 'mobile'), split(-110, 'internet')] });
    expect(said.map((r) => [r.amount, r.categoryId, r.typed])).toEqual([['30', 'mobile', true], ['110', 'internet', false]]);
    const short = startRows({ amount: -20 }, { parts, splits: null });
    expect(short.map((r) => [r.amount, r.categoryId])).toEqual([['20', 'internet'], ['', 'mobile']]);
  });

  it('is not thrown off by cents', () => {
    const rows = fill([row('0.1'), row('0.2'), row('', '', { typed: false })], -0.6);
    expect(amounts(rows)).toEqual(['0.1', '0.2', '0.3']);
    expect(isComplete(rows, -0.6)).toBe(true);
  });
});

describe('what a rule makes of the parts', () => {
  it('finds the roundest percentage', () => {
    expect(percentOf(1265, 6327)).toBe(20);
    expect(percentOf(1250, 10000)).toBe(12.5);
    expect(percentOf(3000, 9000)).toBe(33.33);
    expect(percentOf(100, 64123)).toBe(0.16);
  });

  it('keeps amounts, and lets the open part take the rest', () => {
    const rows = [row('30', 'mobile'), row('35', 'internet', { typed: false })];
    expect(kindsOf(rows)).toEqual(['AMOUNT', 'REST']);
    expect(partsOf(rows, -65, kindsOf(rows))).toEqual([part('AMOUNT', 30, 'mobile'), part('REST', null, 'internet')]);
    // Else the largest does
    expect(kindsOf([row('40'), row('25')])).toEqual(['REST', 'AMOUNT']);
  });

  it('follows what was chosen, with one rest at all times', () => {
    const rows = [row('13', 'mobile', { kind: 'PERCENT' }), row('52', 'internet', { typed: false })];
    expect(partsOf(rows, -65, kindsOf(rows))[0]).toEqual(part('PERCENT', 20, 'mobile'));
    expect(kindsOf([row('13', '', { kind: 'REST' }), row('52', '', { typed: false })])).toEqual(['REST', 'AMOUNT']);
  });

  it('knows how the rule there is divides them', () => {
    const parts = [part('PERCENT', 20, 'mobile'), part('REST', null, 'internet')];
    const rows = [row('60', 'mobile'), row('40', 'internet')];
    expect(kindsOf(rows, parts)).toEqual(['PERCENT', 'REST']);
    // The rest given to the other one
    expect(kindsOf([{ ...rows[0], kind: 'REST' }, rows[1]], parts)).toEqual(['REST', 'AMOUNT']);
  });

  it('says what is wrong with the parts of a rule', () => {
    const rest = part('REST', null, 'internet');
    expect(partsProblem([rest])).toMatch(/two parts/);
    expect(partsProblem([part('AMOUNT', null, 'mobile'), rest])).toMatch(/every amount/);
    expect(partsProblem([part('PERCENT', 60, 'mobile'), part('PERCENT', 40, 'mobile'), rest])).toMatch(/something for the rest/);
    expect(partsProblem([part('PERCENT', 20, 'mobile'), rest])).toBeNull();
  });
});

describe('how a division reads', () => {
  const parts = [part('AMOUNT', 30, 'mobile'), part('PERCENT', 12.5, 'salary'), part('REST', null, 'internet')];
  beforeEach(() => localStorage.setItem('priperfin_currency', 'EUR'));
  afterEach(() => {
    localStorage.removeItem('priperfin_currency');
    i18n.setLocale('en');
  });

  it('in both languages', () => {
    i18n.setLocale('en');
    expect(partsText(parts, categories)).toBe('€30.00 Mobile · 12.5\u00a0% Salary · the rest Internet');
    expect(splitsText([split(-30, 'mobile'), { ...split(-5, null), description: 'Tip' }, split(-1, null)], categories))
      .toBe('€30.00 Mobile · €5.00 Tip · €1.00 Uncategorized');
    expect(partsText([...parts].reverse(), categories)).toMatch(/the rest Internet$/);
    i18n.setLocale('es');
    expect(partsText(parts, categories)).toBe('€30,00 Mobile · 12,5\u00a0% Salary · el resto Internet');
  });

  it('names a rule by its words and categories', () => {
    expect(ruleName(' telco ', parts, categories)).toBe('telco → Mobile + Salary + Internet');
    expect(ruleName('x'.repeat(200), parts, categories)).toHaveLength(100);
    expect(JSON.parse(conditionsFor(' telco '))).toEqual({
      operator: 'AND', conditions: [{ field: 'description', operator: 'contains', value: 'telco' }],
    });
  });

  it('offers income only for money that came in, and what is chosen always', () => {
    const ids = (withIncome: boolean, chosen: string[] = []) =>
      categoryGroups(categories, withIncome, chosen).map((g) => g.choices.map((c) => c.id));
    expect(ids(false)).toEqual([['internet', 'mobile']]);
    expect(ids(true)).toEqual([['internet', 'mobile'], ['salary']]);
    expect(ids(false, ['trip'])).toEqual([['internet', 'mobile', 'trip']]);
  });
});
