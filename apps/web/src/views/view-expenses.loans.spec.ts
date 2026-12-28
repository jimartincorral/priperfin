import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n/i18n';

const { loansApi } = vi.hoisted(() => ({ loansApi: { removePayment: vi.fn(), getAll: vi.fn() } }));
vi.mock('../api/client', () => ({ api: { get: vi.fn() }, bankSyncApi: {}, bankCheckApi: {}, investmentsApi: {}, loansApi }));

const loan = { id: 'l', name: 'Mortgage' };
const payment = { id: 'p', amount: '-665.52', categoryId: 'home', loan, debtPart: '-415.52', isTransfer: false, date: '2026-12-05', description: 'LOAN', splits: [] };
const early = { ...payment, id: 'e', amount: '-5000', debtPart: '-5000', isTransfer: true };

async function screen(transactions: object[]) {
  await import('./view-expenses');
  const el = document.createElement('view-expenses') as any;
  el.currency = 'EUR';
  el.categories = [{ id: 'home', name: 'Home', type: 'EXPENSE', parentId: null }];
  el.transactions = transactions;
  return el;
}

describe('loan payments on the Expenses screen', () => {
  beforeEach(() => i18n.setLocale('en'));
  afterEach(() => i18n.setLocale('en'));

  it('add only their interest to the category they are in', async () => {
    const el = await screen([payment, early]);
    expect(el.filteredSpendByCategory.get('home')).toBe(250);
  });

  it('say how much is spending', async () => {
    const el = await screen([]);
    expect(el.loanNote(payment)).toBe('€250.00 of it is interest, which is spending. €415.52 pays off Mortgage.');
    expect(el.loanNote(early)).toBe('All of it pays off Mortgage, so it does not count as spending.');
    expect(el.loanNote({ ...payment, debtPart: '0' })).toContain('all of it counts as spending');
    expect(el.transferText(early).name).toBe('Pays off Mortgage');
  });

  it('can be taken out of the loan again', async () => {
    const el = await screen([payment]);
    el.askConfirm = vi.fn().mockResolvedValue(true);
    el.loadData = vi.fn();
    await el.unlinkTransfer(payment);
    expect(el.askConfirm.mock.calls[0]).toEqual([
      'Take this payment out of Mortgage? All of it then counts as spending again.', 'Take out of the loan',
    ]);
    expect(loansApi.removePayment).toHaveBeenCalledWith('l', 'p');
  });
});
