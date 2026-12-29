import { render } from 'lit';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n/i18n';

vi.mock('../api/client', () => ({
  api: { get: vi.fn() }, bankSyncApi: {}, bankCheckApi: {}, investmentsApi: {}, loansApi: {}, assetsApi: {}, assetCostsApi: {}, payeesApi: {},
}));

const payment = {
  id: 'p', amount: '-60', categoryId: 'food', isTransfer: false, date: '2026-12-05', splits: [],
  description: 'COMPRA TARJ 4821 SUPER SOL 0231 MADRID', title: 'Super Sol Madrid', payeeId: null, payeeKey: 'super sol madrid',
};
const text = (node: Element) => node.textContent!.replace(/\s+/g, ' ').trim();
let el: any;
const shown = (tx: object, bank = true) => {
  const box = document.createElement('div');
  render(el.renderPayee(tx, bank), box);
  return box;
};

describe('who a payment was with, on the Expenses screen', () => {
  beforeEach(async () => {
    i18n.setLocale('en');
    await import('./view-expenses');
    el = document.createElement('view-expenses');
  });

  it('keeps what the bank wrote, and leads to all payments of the same', () => {
    const box = shown(payment);
    expect(text(box)).toContain('The bank writes: COMPRA TARJ 4821 SUPER SOL 0231 MADRID');
    expect(text(box.querySelector('a')!)).toContain('All from Super Sol Madrid');
    expect(box.querySelector('a')!.getAttribute('href')).toBe('payee?key=super+sol+madrid');
    expect(text(shown(payment, false))).not.toContain('The bank writes');
    expect(text(shown({ ...payment, title: payment.description }))).not.toContain('The bank writes');
  });

  it('lets a name be given, or changed when it has one', () => {
    const button = shown(payment).querySelector('button')!;
    expect(text(button)).toContain('Give it a name');
    button.click();
    expect(el.naming).toEqual({ transactionId: 'p' });
    const named = shown({ ...payment, title: 'Super Sol', payeeId: 'sol' });
    expect(text(named.querySelector('button')!)).toContain('Change the name');
    expect(named.querySelector('a')!.getAttribute('href')).toBe('payee?id=sol');
  });

  it('says nothing of money moved between own accounts', () => {
    expect(shown({ ...payment, payeeId: null, payeeKey: '' }).children).toHaveLength(0);
  });

  it('finds a payment by its name and by the bank’s text', () => {
    el.transactions = [{ ...payment, title: 'Corner shop' }, { ...payment, id: 'q', title: 'Bakery', description: 'BREAD' }];
    el.categories = [];
    const found = (words: string) => {
      el.filterText = words;
      return el.filteredTransactions.map((t: any) => t.id);
    };
    expect(found('corner')).toEqual(['p']);
    expect(found('super sol')).toEqual(['p']);
    expect(found('bakery')).toEqual(['q']);
  });
});
