import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CashLot, CashWallet } from '../api/client';
import { i18n } from '../i18n/i18n';
import {
  accountIcon, categoryChoices, categoryName, daysAgo, foldLots, foundText, lastWallet, lotLink, lotName, lotOf, notExplained,
  partsOf, rememberWallet, restOf, restText, sameAsLast, sinceDay, withoutWalletSide, type PartRow,
} from './cash';

const today = '2026-12-29';
const lot = (day: string, left: number, extra: Partial<CashLot> = {}): CashLot => ({
  id: day, kind: 'WITHDRAWAL', day, amount: 100, left, description: 'ATM', transactionId: day, accountName: 'Everyday', ...extra,
});
const row = (amount: string, categoryId = 'food', description = ''): PartRow => ({ amount, categoryId, description });

beforeEach(() => {
  i18n.setLocale('en');
  localStorage.setItem('priperfin_currency', 'EUR');
});
afterEach(() => {
  localStorage.removeItem('priperfin_currency');
  localStorage.removeItem('priperfin_cash_wallet');
});

describe('what is not explained', () => {
  it('is added up in whole cents, of all of it or since a day', () => {
    const lots = [lot('2026-12-20', 0.1), lot('2026-12-01', 0.2), lot('2026-10-01', 40)];
    expect(notExplained(lots)).toBe(40.3);
    expect(notExplained(lots, daysAgo(31, today))).toBe(0.3);
    expect(daysAgo(31, today)).toBe('2026-11-28');
  });

  it('folds away what is old, but never a single line and never the newest', () => {
    const days = ['2026-12-20', '2026-09-20', '2026-08-20', '2026-07-20', '2026-06-20'];
    const five = days.map((d) => lot(d, 50));
    expect(foldLots(five, today).recent).toHaveLength(3);
    expect(foldLots(five, today).older.map((l) => l.day)).toEqual(days.slice(3));
    expect(foldLots(five.slice(0, 4), today)).toEqual({ recent: five.slice(0, 4), older: [] });
  });

  it('is named by what the bank wrote, or by what it is', () => {
    expect(lotName(lot(today, 5))).toBe('ATM');
    expect(lotName(lot(today, 5, { description: null }))).toBe('Withdrawal');
    expect(lotName(lot(today, 5, { kind: 'COUNT', description: null }))).toBe('Missing when you counted');
  });
});

describe('saying what it went on', () => {
  const last = [
    { amount: 80, categoryId: 'food', description: 'Market' },
    { amount: 60, categoryId: 'clean', description: 'Cleaning' },
  ];

  it('offers what was usual, and less of each when there is less', () => {
    expect(sameAsLast(last, 200)).toEqual([row('80', 'food', 'Market'), row('60', 'clean', 'Cleaning')]);
    const less = sameAsLast(last, 100);
    expect(less.map((r) => r.amount)).toEqual(['57.14', '42.86']);
    expect(restOf(less, 100)).toBe(0);
    // Nothing is offered for a cent that cannot be divided
    expect(sameAsLast(last, 0.01).map((r) => r.amount)).toEqual(['0.01']);
  });

  it('says what is left over, or too much', () => {
    expect(restOf([row('30'), row('')], 100)).toBe(70);
    expect(restText(70)).toBe('€70.00 stays not explained');
    expect(restText(0)).toBe('All of it is explained');
    expect(restText(restOf([row('100.5')], 100))).toBe('€0.50 too much');
  });

  it('sends only rows that are finished, and never too much', () => {
    expect(partsOf([row('30.004', 'food', ' Bread '), row('', '')], 100)).toEqual([{ amount: 30, categoryId: 'food', description: 'Bread' }]);
    expect(partsOf([row('70'), row('30', 'fun')], 100)).toHaveLength(2);
    expect(partsOf([row('70'), row('30.01', 'fun')], 100)).toBeNull();
    expect(partsOf([row('30', '')], 100)).toBeNull();
    expect(partsOf([row('-5')], 100)).toBeNull();
    expect(partsOf([row('', '')], 100)).toBeNull();
  });
});

describe('the lists to choose from', () => {
  const categories = [
    { id: 'pay', name: 'Salary', type: 'INCOME' },
    { id: 'fun', name: 'Fun', icon: '🎈', type: 'EXPENSE' },
    { id: 'bars', name: 'Bars', type: 'EXPENSE', parentId: 'fun' },
    { id: 'art', name: 'Art', type: 'EXPENSE' },
    { id: 'lost', name: 'Lost', type: 'EXPENSE', parentId: 'gone' },
  ];

  it('put each group before its own, without income', () => {
    expect(categoryChoices(categories).map((c) => c.label)).toEqual(['Art', '🎈 Fun', '\u2003Bars', 'Lost']);
    expect(categoryName(categories, null)).toBe('Uncategorized');
  });

  it('say what was found on an account since the day chosen', () => {
    const w = (day: string, amount: number) => ({ id: day, day, amount, description: 'ATM' });
    const found = { accountId: 'a', accountName: 'Everyday', withdrawals: [w('2026-12-03', 50), w('2026-11-03', 70.5), w('2025-06-03', 20)] };
    expect(sinceDay('month', today)).toBe('2026-12-01');
    expect(sinceDay('quarter', today)).toBe('2026-10-01');
    expect(sinceDay('year', today)).toBe('2026-01-01');
    expect(sinceDay('quarter', '2026-01-15')).toBe('2025-11-01');
    expect(foundText(found, sinceDay('month', today))).toBe('1 withdrawal · €50.00');
    expect(foundText(found, sinceDay('year', today))).toBe('2 withdrawals · €120.50');
    expect(foundText(found, sinceDay('all', today))).toContain('3 withdrawals');
    expect(foundText(undefined)).toBe('No withdrawals found');
  });

  it('start with the wallet this phone used last', () => {
    const wallets = [{ id: 'a' }, { id: 'b' }] as CashWallet[];
    expect(lastWallet(wallets)?.id).toBe('a');
    rememberWallet('b');
    expect(lastWallet(wallets)?.id).toBe('b');
    rememberWallet('gone');
    expect(lastWallet(wallets)?.id).toBe('a');
    expect(lastWallet([])).toBeUndefined();
  });
});

describe('on Expenses', () => {
  const accounts = [{ id: 'bank' }, { id: 'purse', isWallet: true }];

  it('leaves out the side of a withdrawal that is in the wallet, and nothing else', () => {
    const rows = [
      { id: 'out', accountId: 'bank', isTransfer: true },
      { id: 'in', accountId: 'purse', isTransfer: true },
      { id: 'bread', accountId: 'purse', isTransfer: false },
      { id: 'left', accountId: 'purse', isTransfer: false, cashKey: 'left:in' },
      { id: 'none', accountId: null, isTransfer: true },
    ];
    expect(withoutWalletSide(rows, accounts).map((r) => r.id)).toEqual(['out', 'bread', 'left', 'none']);
    expect(withoutWalletSide(rows, [{ id: 'bank' }])).toBe(rows);
  });

  it('leads from what is not explained to its withdrawal', () => {
    expect(lotOf({ cashKey: 'left:in' })).toBe('in');
    expect(lotOf({ cashKey: 'extra:x' })).toBeNull();
    expect(lotOf({})).toBeNull();
    expect(lotLink('a b')).toBe('cash?lot=a+b');
    expect([{ isWallet: true, type: 'DEBIT' }, { type: 'CREDIT' }, {}].map(accountIcon)).toEqual(['👛', '💳', '🏦']);
  });
});
