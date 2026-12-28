import { beforeEach, describe, expect, it } from 'vitest';
import { i18n } from '../i18n/i18n';
import { canDivide, leftAfter, missingSavings, sharesText, sourcesText, typedShares } from './savings';

const share = (goalId: string, amount: number) => ({
  goalId, name: goalId, targetAmount: 1000, savedAmount: 0, due: null, amount,
});
const option = (name: string, counted: boolean) => ({
  kind: 'account' as const, id: name, name, amount: 10, counted,
});

describe('savings', () => {
  beforeEach(() => {
    i18n.setLocale('en');
    localStorage.setItem('priperfin_currency', 'EUR');
  });

  it('knows what is missing only when the total follows accounts', () => {
    expect(missingSavings({ source: 'followed', unassigned: -20 })).toBe(20);
    expect(missingSavings({ source: 'followed', unassigned: 20 })).toBe(0);
    expect(missingSavings({ source: 'typed', unassigned: -20 })).toBe(0);
    expect(missingSavings(null)).toBe(0);
  });

  it('names one source, and counts several', () => {
    expect(sourcesText({ options: [option('Everyday', false), option('Rainy day', true)] })).toBe('Rainy day');
    expect(sourcesText({ options: [option('A', true), option('B', true)] })).toBe('2 accounts');
    const fund = { ...option('Fund', true), kind: 'investment' as const };
    expect(sourcesText({ options: [option('A', true), fund] })).toBe('2 accounts and investments');
    expect(sourcesText({ options: [fund, fund] })).toBe('2 investments');
  });

  it('takes what was typed over what was suggested, in cents', () => {
    const shares = [share('trip', 300), share('car', 50)];
    expect(typedShares(shares, {})).toEqual([{ goalId: 'trip', amount: 300 }, { goalId: 'car', amount: 50 }]);
    expect(typedShares(shares, { trip: '99.999', car: '' })).toEqual([
      { goalId: 'trip', amount: 100 },
      { goalId: 'car', amount: 0 },
    ]);
  });

  it('allows handing out all of it, and not a cent more', () => {
    const amounts = (...list: number[]) => list.map((amount) => ({ amount }));
    expect(leftAfter(0.3, amounts(0.1, 0.2))).toBe(0);
    expect(canDivide(0.3, amounts(0.1, 0.2))).toBe(true);
    expect(canDivide(100, amounts(100.01))).toBe(false);
    expect(canDivide(100, amounts(120, -20))).toBe(false);
    expect(canDivide(100, amounts(0, 0))).toBe(false);
    expect(canDivide(100, amounts(NaN, 5))).toBe(false);
  });

  it('says who gets what, leaving out who gets nothing', () => {
    expect(sharesText([share('Trip', 300), share('Car', 0), share('Home', 20)])).toBe('€300.00 to Trip, €20.00 to Home');
  });
});
