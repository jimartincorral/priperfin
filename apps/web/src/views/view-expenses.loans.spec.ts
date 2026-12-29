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

  it('ask what an early repayment changed, next to a rate to review', async () => {
    localStorage.setItem('priperfin_currency', 'EUR');
    await screen([]);
    const teaser = document.createElement('loan-teaser') as any;
    const x = { id: 'x', from: 'new', day: '2026-12-10', amount: 5000 };
    teaser.loans = [
      { ...loan, questions: [x], nextReview: '2020-01-01' },
      { id: 'c', name: 'Car', questions: [x, x], nextReview: null },
      { id: 'q', name: 'Quiet', questions: [], nextReview: null },
    ];
    document.body.append(teaser);
    await teaser.updateComplete;
    const lines = [...teaser.shadowRoot.querySelectorAll('a')].map((a: any) => [a.getAttribute('href'), a.querySelector('span:nth-child(2)').textContent]);
    expect(lines).toEqual([
      ['loans?loan=l', expect.stringMatching(/^The €5,000\.00 of .* looks like an early repayment of Mortgage\. What did it change\?$/)],
      ['loans?loan=c', '2 early repayments of Car to check: what did each change?'],
      ['loans?loan=l', expect.stringContaining('The rate of Mortgage was reviewed')],
    ]);
    teaser.loans = [];
    await teaser.updateComplete;
    expect(teaser.hidden).toBe(true);
    teaser.remove();
    localStorage.removeItem('priperfin_currency');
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
