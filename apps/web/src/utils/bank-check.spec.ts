import { beforeEach, describe, expect, it } from 'vitest';
import type { BankCheck } from '../api/client';
import { i18n } from '../i18n/i18n';
import {
  balanceText,
  causeText,
  differenceText,
  expensesLink,
  headline,
  ownBalance,
  searchText,
  sinceText,
} from './bank-check';

const TODAY = '2026-12-28';
const check = (balance: object = {}, sync: object = {}, over: object = {}): BankCheck => ({
  accountId: 'a1',
  accountName: 'Current',
  accountType: 'DEBIT',
  bankName: 'Abanca',
  sync: { state: 'OK', lastSyncedAt: '2026-12-28T06:00:00Z', failedAt: null, message: null, daysLeft: 90, ...sync },
  balance: {
    state: 'MATCH',
    difference: 0,
    bank: 100,
    asOf: TODAY,
    booked: true,
    lastMatch: null,
    since: null,
    always: false,
    causes: [],
    window: null,
    ...balance,
  },
  ...over,
} as BankCheck);

describe('bank check wording', () => {
  beforeEach(() => {
    localStorage.setItem('priperfin_currency', 'EUR');
    i18n.setLocale('en');
  });

  it('says which way they differ from what is seen here', () => {
    const less = check({ state: 'OFF', difference: 45.1 });
    expect(differenceText(less)).toBe('PriPerFin shows €45.10 less than your bank');
    expect(ownBalance(less)).toBeCloseTo(54.9);
    expect(differenceText(check({ difference: -45.1 }))).toBe('PriPerFin shows €45.10 more than your bank');
  });

  it('talks about a card as what is owed', () => {
    const card = check({ bank: -250, difference: -50 }, {}, { accountType: 'CREDIT' });
    expect(differenceText(card)).toBe('Your bank says you owe €50.00 more');
    expect(balanceText(card, -250)).toBe('€250.00');
    expect(balanceText(card, ownBalance(card))).toBe('€200.00');
    expect(balanceText(check(), -3)).toBe('−€3.00');
  });

  describe('headline', () => {
    it('is silent while all is well, or while it is not sure', () => {
      const quiet = ['MATCH', 'CHECKING', 'IGNORED', 'UNKNOWN'].map((state) => check({ state, difference: 5 }));
      expect(headline(quiet, TODAY)).toBeNull();
      expect(headline([], TODAY)).toBeNull();
    });

    it('names the account that is off', () => {
      expect(headline([check(), check({ state: 'OFF', difference: -5 })], TODAY)).toEqual({
        tone: 'bad',
        text: 'Current: PriPerFin shows €5.00 more than your bank',
      });
    });

    it('counts a bank that stopped syncing once', () => {
      const expired = { state: 'EXPIRED' };
      const both = [check({}, expired), check({}, expired, { accountId: 'a2' })];
      expect(headline(both, TODAY)).toEqual({
        tone: 'bad',
        text: 'Abanca: access has ended, nothing new arrives',
      });
      expect(headline([...both, check({ state: 'OFF', difference: 5 })], TODAY)).toEqual({
        tone: 'bad',
        text: '2 things to check with your bank',
      });
    });

    it('says since when nothing arrives, and warns before access ends', () => {
      const failed = check({}, { state: 'FAILED', lastSyncedAt: '2026-12-20T06:00:00Z' });
      expect(headline([failed], TODAY)?.text).toBe('Abanca: the last sync failed, nothing new since Dec 20');
      expect(headline([check({}, { state: 'EXPIRING', daysLeft: 5 })], TODAY)).toEqual({
        tone: 'warn',
        text: 'Abanca: access ends in 5 days',
      });
      expect(headline([check({}, { state: 'EXPIRING', daysLeft: 1 })], TODAY)?.text).toBe('Abanca: access ends tomorrow');
    });
  });

  it('says since when they differ', () => {
    expect(sinceText(check({ since: '2026-12-12', lastMatch: '2026-12-10' }), TODAY)).toBe(
      'They matched on Dec 10 and have been different since Dec 12.',
    );
    expect(sinceText(check({ since: '2026-12-12', always: true }), TODAY)).toBe('They have never matched.');
    expect(sinceText(check({ since: '2026-12-12' }), TODAY)).toBe('Different since Dec 12.');
    expect(sinceText(check(), TODAY)).toBe('');
  });

  it('explains a starting balance, with a word on overdrafts when it may be one', () => {
    const start = (over: object) => ({ kind: 'start' as const, month: null, current: 0, corrected: 950, ...over });
    expect(causeText(start({}), check())).toEqual({
      title: 'The starting balance was never set',
      body: 'The account starts from €0.00. Starting from €950.00 makes it match your bank.',
    });
    expect(causeText(start({ current: -20 }), check({ booked: false })).body).toContain('from −€20.00');
    expect(causeText(start({ current: -20 }), check({ booked: false })).body).toContain('overdraft');
    expect(causeText(start({ month: '2026-12' }), check()).title).toBe(
      'The starting balance for December 2026 looks wrong',
    );
  });

  it('says what to look for, and where', () => {
    const window = { from: '2026-12-03', to: '2026-12-16' };
    expect(searchText(check({ difference: -45.1, window }), TODAY)).toBe(
      'Compare with your bank’s own list between Dec 3 and Dec 16. ' +
        'Look for a payment of €45.10 that is missing here, or for that much money in that your bank does not have.',
    );
    expect(searchText(check({ difference: 45.1 }), TODAY)).toContain('Look for €45.10 of money in');
    expect(expensesLink('a1', window.from, window.to)).toBe(
      './?mode=custom&startDate=2026-12-03&endDate=2026-12-16&accountId=a1',
    );
  });
});
