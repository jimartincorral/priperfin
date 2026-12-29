import { render } from 'lit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n/i18n';

const { api, exceptionalApi } = vi.hoisted(() => ({ api: { get: vi.fn(), post: vi.fn() }, exceptionalApi: { set: vi.fn() } }));
vi.mock('../api/client', () => ({
  api, exceptionalApi, bankSyncApi: {}, bankCheckApi: {}, investmentsApi: {}, loansApi: {}, assetsApi: {}, assetCostsApi: {},
}));

const payment = { id: 'p', amount: '-900', categoryId: 'home', isTransfer: false, date: '2026-12-05', description: 'SOFAS', splits: [], exceptional: false };
const parts = { ...payment, splits: [{ amount: '-700', exceptional: true }, { amount: '-200', exceptional: false }] };
let el: any;
const drawn = (template: unknown) => {
  const box = document.createElement('div');
  render(template as any, box);
  return box;
};
const field = (tx: object) => drawn(el.renderExceptionalField(tx));
const box = (tx: object) => field(tx).querySelector('input');

describe('exceptional payments on the Expenses screen', () => {
  beforeEach(async () => {
    i18n.setLocale('en');
    localStorage.setItem('priperfin_currency', 'EUR');
    await import('./view-expenses');
    el = document.createElement('view-expenses');
    el.notify = vi.fn();
    el.loadBudgets = vi.fn();
    el.loadSuggestions = vi.fn();
    el.transactions = [payment, { ...payment, id: 'other' }];
  });
  afterEach(() => {
    vi.resetAllMocks();
    localStorage.removeItem('priperfin_currency');
  });

  it('can be said of what was paid or received, not of what is no spending or is settled elsewhere', () => {
    expect(box(payment)!.checked).toBe(false);
    expect(box({ ...payment, amount: '900', exceptional: true })!.checked).toBe(true);
    for (const over of [{ isTransfer: true }, { loan: { id: 'l' } }, { cashKey: 'left:1' }]) expect(box({ ...payment, ...over })).toBeNull();
  });

  it('tells when only a part is', () => {
    const some = box(parts)!;
    expect([some.checked, some.indeterminate]).toEqual([false, true]);
    expect(field(parts).textContent).toContain('€700.00 of it is marked, in its parts.');
  });

  it('is on the row', () => {
    expect(drawn(el.exceptionalChip(payment)).textContent).toBe('');
    const chip = drawn(el.exceptionalChip(parts)).querySelector('span')!;
    expect([chip.textContent, chip.title]).toEqual(['Exceptional', '€700.00 exceptional']);
    expect(drawn(el.exceptionalChip({ ...payment, isTransfer: true, exceptional: true })).textContent).toBe('');
  });

  it('is saved at once for all of it, and stays as it was when that fails', async () => {
    el.sheetTx = payment;
    await el.setExceptional(payment, true);
    expect(exceptionalApi.set).toHaveBeenCalledWith('p', true);
    expect(el.transactions.map((t: any) => t.exceptional)).toEqual([true, false]);
    expect(el.sheetTx.exceptional).toBe(true);
    expect(el.notify).toHaveBeenLastCalledWith('Averages and forecasts now leave it out.');
    expect(el.loadBudgets).toHaveBeenCalledTimes(1);
    expect(el.loadSuggestions).toHaveBeenCalledTimes(1);

    exceptionalApi.set.mockRejectedValue(new Error('No connection'));
    await el.setExceptional(el.transactions[0], false);
    expect(el.transactions[0].exceptional).toBe(true);
    expect(el.notify).toHaveBeenLastCalledWith('Could not save: No connection');
  });

  it('can be said of a new one', async () => {
    api.post.mockResolvedValue({});
    el.loadData = vi.fn();
    el.newTransaction = { ...el.newTransaction, description: 'Sofa', amount: 900 };
    const draft = drawn(el.renderExceptionalDraft()).querySelector('input')!;
    draft.checked = true;
    draft.dispatchEvent(new Event('change'));
    await el.createTransaction();
    expect(api.post).toHaveBeenCalledWith('/transactions', expect.objectContaining({ amount: -900, exceptional: true }));
    // The next one starts without it
    expect(el.newTransaction.exceptional).toBe(false);
  });
});
