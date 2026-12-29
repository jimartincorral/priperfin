import { beforeEach, describe, expect, it } from 'vitest';
import { i18n } from '../i18n/i18n';
import { findPayees, howOften, payeeLink, previewText, totalText, usesText, usualText, writtenText } from './payees';

const named = (id: string, name: string, words: string[] = [], ibans: string[] = []) => ({
  id, name, words, ibans, categoryId: null, payments: 3, last: '2026-12-01',
});
const list = {
  tidy: true,
  payees: [named('s', 'Súper Sol', ['super sol']), named('l', 'Landlord', [], ['ES9100000000000000000001'])],
  unnamed: [{ key: 'kiosk', name: 'Kiosk Plaza', payments: 2, last: '2026-12-01' }],
};

beforeEach(() => {
  i18n.setLocale('en');
  localStorage.setItem('priperfin_currency', 'EUR');
});

describe('payees', () => {
  it('links to the page of one, by its name or by how it is shown', () => {
    expect(payeeLink({ id: 'a', key: 'x' })).toBe('payee?id=a');
    expect(payeeLink({ id: null, key: 'h&m café' })).toBe('payee?key=h%26m+caf%C3%A9');
    expect(payeeLink({ id: null, key: '' })).toBeNull();
  });

  it('finds them without accents or capitals, by name, words or account', () => {
    const names = (text: string) => {
      const { payees, unnamed } = findPayees(list, text);
      return [...payees, ...unnamed].map((p) => p.name);
    };
    expect(names('SUPER')).toEqual(['Súper Sol']);
    expect(names('plaza kiosk')).toEqual(['Kiosk Plaza']);
    expect(names('es9100')).toEqual(['Landlord']);
    expect(names('sol plaza')).toEqual([]);
    expect(names('  ')).toHaveLength(3);
  });

  it('says how often and when last', () => {
    const today = '2026-12-29';
    expect(usesText({ payments: 34, last: '2026-12-12' }, today)).toBe('34 payments, the last on Dec 12');
    expect(usesText({ payments: 1, last: '2026-12-12' }, today)).toBe('1 payment, on Dec 12');
    expect(usesText({ payments: 0, last: null }, today)).toBe('No payments');
  });

  it('says what it all came to, less what came back', () => {
    expect(totalText({ paid: 120, received: 20 })).toEqual({ amount: '€100.00', label: expect.stringContaining('€20.00') });
    expect(totalText({ paid: 120, received: 0 }).label).not.toContain('€');
    expect(totalText({ paid: 0, received: 1500 }).amount).toBe('€1,500.00');
  });

  it('puts how often in words', () => {
    const often = (count: number, months: number) => howOften({ amount: 1, steady: false, count, months });
    expect(often(120, 12)).toBe('about 2 times a week');
    expect(often(52, 12)).toBe('about once a week');
    expect(often(24, 12)).toBe('about 2 times a month');
    expect(often(12, 12)).toBe('about once a month');
    expect(often(4, 12)).toBe('about every 3 months');
    expect(often(1, 12)).toBe('about once a year');
    // Twice in the two months since it began says nothing yet
    expect(often(2, 2)).toBeNull();
    expect(howOften(null)).toBeNull();
  });

  it('says what a payment usually is, and exactly when it is always the same', () => {
    expect(usualText({ amount: 12.99, steady: true, count: 8, months: 12 })).toEqual({ label: 'Each time', amount: '€12.99' });
    expect(usualText({ amount: 40, steady: false, count: 8, months: 12 })).toEqual({ label: 'Usually', amount: 'about €40.00' });
    expect(usualText({ amount: 40, steady: true, count: 1, months: 12 }).label).toBe('Usually');
  });

  it('tells which payments the words are about', () => {
    const texts = ['A', 'B', 'C', 'D'].map((description) => ({ description, payments: 1 }));
    expect(previewText({ payments: 4, withoutCategory: 0, texts, taken: null })).toBe('For 4 payments: “A”, “B”, “C”…');
    expect(previewText({ payments: 1, withoutCategory: 0, texts: texts.slice(0, 1), taken: null })).toBe('For 1 payment: “A”');
    expect(previewText({ payments: 0, withoutCategory: 0, texts: [], taken: null })).toBe('No payment has these words.');
  });

  it('lists how it is written now, and how many ways more', () => {
    expect(writtenText({ shown: ['A'] })).toBe('“A”');
    expect(writtenText({ shown: ['A', 'B', 'C'] })).toBe('“A”, “B” and “C”');
    expect(writtenText({ shown: ['A', 'B', 'C', 'D', 'E'] })).toBe('“A”, “B” and 3 more');
  });
});
