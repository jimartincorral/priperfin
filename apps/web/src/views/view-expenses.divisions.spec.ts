import { beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n/i18n';

const { api } = vi.hoisted(() => ({ api: { get: vi.fn(), post: vi.fn() } }));
vi.mock('../api/client', () => ({
  api, bankSyncApi: {}, bankCheckApi: {}, divisionsApi: {}, investmentsApi: {}, loansApi: {}, assetsApi: {}, assetCostsApi: {}, payeesApi: {},
}));

const splits = [{ amount: '-30', categoryId: 'mobile' }, { amount: '-35', categoryId: 'internet' }];
let el: any;

describe('divided payments on the Expenses screen', () => {
  beforeEach(async () => {
    vi.resetAllMocks();
    i18n.setLocale('en');
    localStorage.setItem('priperfin_currency', 'EUR');
    await import('./view-expenses');
    el = document.createElement('view-expenses');
    el.categories = [{ id: 'mobile', name: 'Mobile' }, { id: 'internet', name: 'Internet' }];
    el.loadData = vi.fn();
  });

  it('says what a payment is divided into, and who did it', () => {
    expect(el.partsNote({ splits })).toBe('Divided: €30.00 Mobile · €35.00 Internet.');
    expect(el.partsNote({ splits, dividedByRuleId: 'r' })).toBe('Divided by a rule: €30.00 Mobile · €35.00 Internet.');
  });

  it('counts a divided payment by its parts: in the filter, the breakdown and what lacks a category', () => {
    el.transactions = [
      { id: 'a', date: '2026-12-05', amount: '-65', description: 'TELCO', categoryId: null, splits },
      { id: 'b', date: '2026-12-06', amount: '-9', description: 'BAR', categoryId: null, splits: [] },
    ];
    const ids = () => el.filteredTransactions.map((t: any) => t.id);
    expect(el.needsReviewTransactions.map((t: any) => t.id)).toEqual(['b']);
    el.filterCategoryId = 'mobile';
    expect(ids()).toEqual(['a']);
    expect([...el.filteredSpendByCategory]).toEqual([['mobile', 30]]);
    el.filterCategoryId = 'uncategorized';
    expect(ids()).toEqual(['b']);
  });

  it('shows the earlier payments of the rule that was made on the way', async () => {
    await el.handleSplitSave(new CustomEvent('save', { detail: { transactionId: 't', ruleId: null } }));
    expect(el.earlierRule).toBeNull();
    await el.handleSplitSave(new CustomEvent('save', { detail: { transactionId: 't', ruleId: 'r' } }));
    expect(el.earlierRule).toBe('r');
    expect(el.loadData).toHaveBeenCalledTimes(2);
  });

  it('never applies a rule that divides without showing what it would do', async () => {
    api.post.mockResolvedValue({ id: 'r2' });
    el.askConfirm = vi.fn();
    await el.handleRuleSave(new CustomEvent('save', { detail: { name: 'x', parts: [] } }));
    expect(el.earlierRule).toBe('r2');
    expect(el.askConfirm).not.toHaveBeenCalled();
    expect(api.post).toHaveBeenCalledTimes(1);
  });
});
