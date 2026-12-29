import { render } from 'lit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n/i18n';

const { assetCostsApi } = vi.hoisted(() => ({ assetCostsApi: { setPayment: vi.fn() } }));
vi.mock('../api/client', () => ({
  api: { get: vi.fn() }, bankSyncApi: {}, bankCheckApi: {}, investmentsApi: {}, loansApi: {}, assetsApi: {}, assetCostsApi,
}));

const payment = { id: 'p', amount: '-60', categoryId: 'petrol', isTransfer: false, date: '2026-12-05', description: 'PETROL', splits: [], assetId: null, assetLeftOut: false };
let el: any;
const field = (tx: object) => {
  const box = document.createElement('div');
  render(el.renderAssetField(tx, 'd-input'), box);
  return box.querySelector('select');
};
const picked = (tx: object) => [...field(tx)!.options].find((o) => o.hasAttribute('selected'))?.textContent;

describe('what a payment is a cost of, on the Expenses screen', () => {
  beforeEach(async () => {
    i18n.setLocale('en');
    await import('./view-expenses');
    el = document.createElement('view-expenses');
    el.notify = vi.fn();
    el.assets = [{ id: 'car', name: 'Small car' }];
    el.transactions = [payment];
  });
  afterEach(() => vi.resetAllMocks());

  it('is asked only of what can be a cost, and only by who owns something', () => {
    expect([...field(payment)!.options].map((o) => o.textContent)).toEqual(['As its category or bill', 'Small car', 'Nothing you own']);
    expect(field({ ...payment, amount: '60' })).toBeNull();
    expect(field({ ...payment, isTransfer: true })).toBeNull();
    // Its loan says it
    expect(field({ ...payment, loan: { id: 'l', name: 'Loan' } })).toBeNull();
    el.assets = [];
    expect(field(payment)).toBeNull();
  });

  it('shows what was said', () => {
    expect(picked(payment)).toBe('As its category or bill');
    expect(picked({ ...payment, assetId: 'car' })).toBe('Small car');
    expect(picked({ ...payment, assetLeftOut: true })).toBe('Nothing you own');
  });

  it('is saved at once, and stays as it was when that fails', async () => {
    assetCostsApi.setPayment.mockResolvedValue({});
    await el.setAsset(payment, 'car');
    expect(assetCostsApi.setPayment).toHaveBeenLastCalledWith('p', 'car', false);
    expect(el.transactions[0]).toMatchObject({ assetId: 'car', assetLeftOut: false });
    await el.setAsset(payment, 'none');
    expect(assetCostsApi.setPayment).toHaveBeenLastCalledWith('p', null, true);
    await el.setAsset(payment, '');
    expect(assetCostsApi.setPayment).toHaveBeenLastCalledWith('p', null, false);
    assetCostsApi.setPayment.mockRejectedValue(new Error('No connection'));
    await el.setAsset(payment, 'car');
    expect(el.transactions[0]).toMatchObject({ assetId: null, assetLeftOut: false });
    expect(el.notify).toHaveBeenLastCalledWith('Could not save: No connection');
  });
});
