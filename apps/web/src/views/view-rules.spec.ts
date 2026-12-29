import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n/i18n';

const { api, divisionsApi, suggestionsApi } = vi.hoisted(() => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  divisionsApi: { forPayment: vi.fn(), payments: vi.fn(), divide: vi.fn(), undo: vi.fn() },
  suggestionsApi: { getAll: vi.fn(), accept: vi.fn(), dismiss: vi.fn(), undoCategories: vi.fn() },
}));
vi.mock('../api/client', () => ({ api, divisionsApi, suggestionsApi }));

const conditionsJson = JSON.stringify({ operator: 'AND', conditions: [{ field: 'description', operator: 'contains', value: 'telco' }] });
const parts = [
  { id: '1', kind: 'AMOUNT', value: '30', categoryId: 'mobile', costObjectId: null, description: null },
  { id: '2', kind: 'REST', value: null, categoryId: 'internet', costObjectId: null, description: null },
];
const rule = (id: string, over: object) => ({ id, name: id, mode: 'AUTO_APPLY', enabled: true, conditionsJson, category: null, categoryId: null, parts: [], ...over });
const rules = [
  rule('telco', { parts }),
  rule('shop', { categoryId: 'food', category: { id: 'food', name: 'Food', icon: '🍎' } }),
];
const settle = async (el: any) => {
  await new Promise((r) => setTimeout(r, 10));
  await el.updateComplete;
};
const text = (el: any) => el.renderRoot.textContent.replace(/\s+/g, ' ').trim();

describe('rules that divide, on the Rules screen', () => {
  const mount = async () => {
    await import('./view-rules');
    const el: any = document.createElement('view-rules');
    document.body.append(el);
    await settle(el);
    await settle(el);
    return el;
  };
  const earlier = (el: any) => el.renderRoot.querySelector('divide-earlier') as any;

  beforeEach(() => {
    vi.resetAllMocks();
    i18n.setLocale('en');
    localStorage.setItem('priperfin_currency', 'EUR');
    api.get.mockImplementation(async (url: string) => {
      if (url.startsWith('/rules')) return rules;
      if (url.startsWith('/categories')) return [{ id: 'mobile', name: 'Mobile' }, { id: 'internet', name: 'Internet' }];
      return [];
    });
    api.post.mockResolvedValue({ matchCount: 0, id: 'new' });
    api.patch.mockResolvedValue({ id: 'telco', enabled: true });
    suggestionsApi.getAll.mockResolvedValue({ total: 0, categorise: [], divide: [], rules: [], budgets: [], categories: [] });
    divisionsApi.payments.mockResolvedValue({ rule: { id: 'telco', name: 'telco' }, transactions: [] });
  });
  afterEach(() => {
    localStorage.removeItem('priperfin_currency');
    document.body.innerHTML = '';
  });

  it('says what each part is', async () => {
    expect(text(await mount())).toMatch(/🔀 .30\.00 Mobile · the rest Internet/);
  });

  it('lets the user pick the payments instead of applying it to all', async () => {
    const el = await mount();
    await el.applyRule(rules[0]);
    await settle(el);
    expect(api.post).not.toHaveBeenCalled();
    expect(earlier(el).rule).toBe('telco');
    // Asked for, so it says when there are none
    expect(earlier(el).quiet).toBe(false);
    earlier(el).dispatchEvent(new CustomEvent('close'));
    await settle(el);
    expect(earlier(el).rule).toBeNull();
  });

  it('shows the earlier payments after saving one, not after saving another rule', async () => {
    const el = await mount();
    el.editingRule = rules[0];
    await el.handleSave({ name: 'telco', parts });
    await settle(el);
    expect(divisionsApi.payments).toHaveBeenCalledWith('telco');
    divisionsApi.payments.mockClear();
    el.editingRule = rules[1];
    await el.handleSave({ name: 'shop', categoryId: 'food' });
    await settle(el);
    expect(divisionsApi.payments).not.toHaveBeenCalled();
  });
});
