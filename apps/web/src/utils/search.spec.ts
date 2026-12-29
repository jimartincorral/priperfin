import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FoundTransaction, SearchResult } from '../api/client';
import { i18n } from '../i18n/i18n';
import { amountText, countText, detailText, headline, isIncome, net, netOf, notes, searchLink, transactionLink } from './search';

const today = '2026-12-29';
const found = (over: Partial<SearchResult> = {}): SearchResult => ({
  count: 3, transfers: 0, paid: 0, received: 0, notSpending: 0, first: '2025-03-03', last: '2026-12-10',
  years: [], listed: 3, transactions: [], ...over,
});
const tx = (over: Partial<FoundTransaction> = {}): FoundTransaction => ({
  id: 't1', day: '2026-03-05', amount: -45.9, matched: -45.9, description: 'Garage', notes: null,
  category: { name: 'Repairs', icon: '🔧', parentName: 'Car' }, accountName: 'Current', split: false, pending: false, exceptional: false, kind: null, ...over,
});

describe('what a search comes to', () => {
  beforeEach(() => {
    i18n.setLocale('en');
    localStorage.setItem('priperfin_currency', 'EUR');
  });
  afterEach(() => {
    i18n.setLocale('en');
    localStorage.removeItem('priperfin_currency');
  });

  it('says what was paid, less what came back', () => {
    expect(headline(found({ paid: 1240.5 }))).toEqual({ amount: '€1,240.50', label: 'paid' });
    expect(headline(found({ paid: 100, received: 30 }))).toEqual({
      amount: '€70.00', label: 'paid, after the €30.00 that came back',
    });
  });

  it('says what was received when that is most of it', () => {
    expect(headline(found({ received: 2000 }))).toEqual({ amount: '€2,000.00', label: 'received' });
    expect(headline(found({ received: 2000, paid: 50 }))).toEqual({ amount: '€1,950.00', label: 'received, less €50.00 paid' });
  });

  it('does not take one from the other when no words were asked for', () => {
    const mixed = found({ paid: 900, received: 5000 });
    expect(headline(mixed, false)).toEqual({ amount: '€900.00', label: 'paid, and €5,000.00 received' });
    expect(headline(found({ paid: 900 }), false)).toEqual({ amount: '€900.00', label: 'paid' });
  });

  it('has no figure for transfers alone', () => {
    expect(headline(found({ transfers: 3 }))).toBeNull();
  });

  it('counts a year in the same direction as the whole', () => {
    const paid = isIncome(found({ paid: 100, received: 30 }));
    expect(netOf({ paid: 0.3, received: 0.1 }, paid)).toBe(0.2);
    expect(net(netOf({ paid: 0, received: 30 }, paid))).toBe('−€30.00');
  });

  it('says how many there are and since when', () => {
    expect(countText(found(), today)).toMatch(/^3 transactions, from .*2025 to .*10.*2026$/);
    expect(countText(found({ count: 1, first: '2026-12-10' }), today)).toMatch(/^1 transaction, on .*10/);
    expect(countText(found({ count: 2, first: '2026-12-10' }), today)).toMatch(/^2 transactions, on .*10/);
    expect(countText(found({ count: 0, first: null, last: null }), today)).toBe('');
  });

  it('says what is not spending and what is not added up', () => {
    expect(notes(found())).toEqual([]);
    expect(notes(found({ notSpending: 400, transfers: 1 }))).toEqual([
      '€400.00 of it paid off a loan or went into an investment, so your reports do not count it as spending.',
      '1 transfer between your accounts is listed but not added up.',
    ]);
    expect(notes(found({ transfers: 4 }))[0]).toContain('4 transfers');
  });

  it('describes a transaction', () => {
    expect(detailText(tx(), today)).toMatch(/5.* · .*Repairs.* · Current$/);
    expect(detailText(tx({ category: null, accountName: null }), today)).toMatch(/ · Uncategorized$/i);
    expect(detailText(tx({ category: null, kind: 'transfer' }), today)).toMatch(/ · Transfer · Current$/);
    expect(detailText(tx({ category: null, split: true, pending: true }), today)).toMatch(/ · Pending · Split into several categories · Current$/);
    expect(detailText(tx({ exceptional: true }), today)).toMatch(/5.* · Exceptional · .*Repairs/);
    expect(amountText(-45.9)).toBe('−€45.90');
    expect(amountText(12)).toBe('+€12.00');
  });

  it('links to a transaction in its month, and to a search', () => {
    expect(transactionLink(tx())).toBe('./?mode=month&month=3&year=2026&tx=t1');
    expect(searchLink(' café & co ')).toBe('search?q=caf%C3%A9+%26+co');
    expect(searchLink('  ')).toBe('search');
  });

  it('reads in Spanish', () => {
    i18n.setLocale('es');
    expect(headline(found({ paid: 100, received: 30 }))!.label).not.toContain('paid');
    expect(countText(found(), today)).toContain('2025');
    expect(notes(found({ notSpending: 1, transfers: 1 })).join(' ')).not.toMatch(/transfer between|spending/);
  });
});
