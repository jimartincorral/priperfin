import { beforeEach, describe, expect, it } from 'vitest';
import type { BudgetSuggestion, CategorySuggestion, RuleSuggestion, Suggestions } from '../api/client';
import { en } from '../i18n/en';
import { es } from '../i18n/es';
import { i18n } from '../i18n/i18n';
import { byTransaction, countText, describe as wording, newCategoryName, newRuleName, reasonText, shopsText } from './suggestions';

const categories = [
  { id: 'food', name: 'Food', icon: '🍎' },
  { id: 'fun', name: 'Fun', icon: '🎉' },
];
const rule = (over: Partial<RuleSuggestion>): RuleSuggestion => ({
  key: 'k', kind: 'rule-new', categoryId: 'food', agree: 9, total: 10, rule: null, ...over,
});
const budget = (over: Partial<BudgetSuggestion>): BudgetSuggestion => ({
  key: 'k', kind: 'budget-new', categoryId: 'food', amount: 170, period: 'MONTHLY', current: null,
  typical: 163.69, count: 6, months: 6, ...over,
});
const category = (over: Partial<CategorySuggestion>): CategorySuggestion => ({
  key: 'k', kind: 'category-split', basis: { kind: 'words', text: 'repsol' }, name: 'Repsol',
  fromId: 'food', intoId: 'food', transactionIds: ['a', 'b'], amount: 50, share: 0.524, ...over,
});

describe('how suggestions read', () => {
  beforeEach(() => {
    localStorage.setItem('priperfin_currency', 'EUR');
    i18n.setLocale('en');
  });

  it('leaves no placeholder open and misses no text, in both languages', () => {
    const all = [
      { key: 'k', kind: 'categorise' as const, payee: 'BAR PEPE', categoryId: 'food', because: { kind: 'payee' as const, text: 'bar pepe', agree: 3, total: 3 }, transactions: [] },
      ...(['rule-automatic', 'rule-category', 'rule-corrected', 'rule-unused'] as const).map((kind) =>
        rule({ kind, rule: { name: 'Bar', categoryId: 'fun' } })),
      rule({ field: 'description', text: 'bar pepe' }),
      rule({ field: 'mcc', text: '5411', agree: 10 }),
      ...(['budget-new', 'budget-raise', 'budget-lower', 'budget-yearly'] as const).flatMap((kind) => [
        budget({ kind, current: 100 }),
        budget({ kind, current: 100, period: 'YEARLY' }),
      ]),
      category({}),
      category({ kind: 'category-new', name: null, basis: { kind: 'mcc', text: '5995' }, fromId: null, intoId: null }),
      category({ kind: 'category-merge', basis: null, name: null, fromId: 'fun' }),
      ...[-900, 900].map((amount) => ({
        key: 'k', kind: 'exceptional' as const, monthly: 75, usual: 1200, unsure: amount < 0,
        transaction: { id: 't', date: '2026-12-01', amount, description: 'SOFAS' },
      })),
      ...[-500, 500].map((amount) => ({
        key: 'k', kind: 'investment-payment' as const, investmentId: 'i', investment: 'Fund',
        transaction: { id: 'a', date: '2026-12-08', amount, description: 'SUBSCRIPTION' },
      })),
      ...(['HOME', 'CAR', 'OTHER'] as const).map((assetKind, i) => ({
        key: 'k', kind: 'asset-costs' as const, assetId: 'x', asset: 'Mine', assetKind,
        names: ['Petrol', 'Garage', 'Insurance'].slice(i),
      })),
      ...[[1, false, true], [2, false, true], [1, true, true], [1, true, false]].map(([n, unusual, fits]) => ({
        key: 'k', kind: 'divide' as const, rule: { id: 'r', name: 'Market' }, unusual: !!unusual, typical: -50,
        transactions: Array.from({ length: Number(n) }, (_, i) => ({
          id: `${i}`, date: '2026-12-05', amount: -50, description: 'MARKET',
          splits: fits ? [
            { amount: -40, categoryId: 'food', costObjectId: null, description: null },
            { amount: -10, categoryId: 'fun', costObjectId: null, description: null },
          ] : null,
        })),
      })),
      ...(['rule-divide', 'rule-parts'] as const).map((kind) => ({
        key: 'k', kind, agree: 3, total: 4, text: 'market', rule: kind === 'rule-parts' ? { name: 'Market', categoryId: null } : null,
        parts: [
          { kind: 'PERCENT' as const, value: 20, categoryId: 'fun', costObjectId: null, description: null },
          { kind: 'REST' as const, value: null, categoryId: 'food', costObjectId: null, description: null },
        ],
      })),
    ];
    for (const language of ['en', 'es'] as const) {
      i18n.setLocale(language);
      for (const s of all) {
        const { title, detail } = wording(s, categories);
        for (const text of [title, detail]) {
          expect(text, `${language} ${s.kind}`).not.toMatch(/[{}]|undefined|null|NaN|suggestions\./);
          expect(text.length).toBeGreaterThan(5);
        }
      }
      for (const kind of ['payee', 'iban', 'words', 'mcc', 'rule'] as const) {
        expect(reasonText({ kind, text: '5411', agree: 4, total: 5 })).not.toMatch(/[{}]|suggestions\./);
      }
    }
  });

  it('has the same shops in both languages', () => {
    expect(Object.keys(es.suggestions.shops)).toEqual(Object.keys(en.suggestions.shops));
  });

  it('names shops by what they sell, or else by their code', () => {
    expect(shopsText('5411')).toBe('supermarkets');
    expect(shopsText('1234')).toBe('shops with code 1234');
  });

  it('proposes names the user can change', () => {
    expect(newCategoryName(category({ name: null, basis: { kind: 'mcc', text: '5995' } }))).toBe('Pet shops');
    expect(newCategoryName(category({}))).toBe('Repsol');
    expect(newRuleName(rule({ field: 'mcc', text: '5411' }), categories)).toBe('supermarkets → Food');
    expect(newRuleName(rule({ field: 'description', text: 'x'.repeat(200) }), categories)).toHaveLength(100);
  });

  it('counts one and many', () => {
    expect(countText('waiting', 1)).toBe('1 suggestion');
    expect(countText('apply_similar', 2, { payee: 'Bar Pepe' })).toBe('Give the other 2 from Bar Pepe the same category?');
  });

  it('finds the suggested category of each transaction', () => {
    const map = byTransaction({
      categorise: [{
        key: 'k', kind: 'categorise', payee: 'Bar', categoryId: 'food',
        because: { kind: 'payee', text: 'bar', agree: 2, total: 2 },
        transactions: ['a', 'b'].map((id) => ({ id, date: '2026-12-01', amount: -1, description: 'Bar' })),
      }],
    } as unknown as Suggestions);
    expect(map.get('b')).toEqual({ key: 'k', categoryId: 'food', reason: 'You chose it the last 2 times.' });
    expect(byTransaction(null).size).toBe(0);
  });
});
