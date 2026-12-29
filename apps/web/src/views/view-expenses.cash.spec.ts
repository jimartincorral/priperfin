import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n/i18n';

const { cashApi } = vi.hoisted(() => ({ cashApi: { get: vi.fn(), spend: vi.fn() } }));
vi.mock('../api/client', () => ({ api: { get: vi.fn() }, bankSyncApi: {}, bankCheckApi: {}, investmentsApi: {}, loansApi: {}, assetsApi: {}, cashApi }));

const base = { date: '2026-12-20', splits: [], isTransfer: false, categoryId: null };
const out = { ...base, id: 'out', amount: '-100', accountId: 'bank', isTransfer: true, description: 'ATM' };
const into = { ...base, id: 'in', amount: '100', accountId: 'purse', isTransfer: true, description: 'ATM' };
const bread = { ...base, id: 'bread', amount: '-30', accountId: 'purse', categoryId: 'food', description: 'Bread' };
const left = { ...base, id: 'left', amount: '-70', accountId: 'purse', cashKey: 'left:in', description: 'ATM' };
const extra = { ...base, id: 'extra', amount: '20', accountId: 'purse', cashKey: 'extra:x', description: 'Robin', account: { name: 'Robin' } };

const text = (el: any) => el?.textContent.replace(/\s+/g, ' ').trim() ?? '';
async function screen(transactions: object[]) {
  await import('./view-expenses');
  const el = document.createElement('view-expenses') as any;
  el.currency = 'EUR';
  el.accounts = [{ id: 'bank', name: 'Everyday' }, { id: 'purse', name: 'Robin', isWallet: true }];
  el.categories = [{ id: 'food', name: 'Food', type: 'EXPENSE', parentId: null }];
  el.transactions = transactions;
  return el;
}

beforeEach(() => {
  i18n.setLocale('en');
  localStorage.setItem('priperfin_currency', 'EUR');
});
afterEach(() => {
  vi.resetAllMocks();
  vi.useRealTimers();
  localStorage.removeItem('priperfin_currency');
});

describe('cash on the Expenses screen', () => {
  it('lists a withdrawal once next to all accounts, and as it is in its wallet', async () => {
    const el = await screen([out, into, bread, left]);
    const ids = () => el.filteredTransactions.map((t: any) => t.id).sort();
    expect(ids()).toEqual(['bread', 'left', 'out']);
    el.selectedAccountId = 'purse';
    expect(ids()).toEqual(['bread', 'in', 'left', 'out']);
  });

  it('asks for no category for what PriPerFin keeps itself', async () => {
    const el = await screen([left, extra, { ...bread, id: 'new', categoryId: null }]);
    expect(el.needsReviewTransactions.map((t: any) => t.id)).toEqual(['new']);
    el.quickFilter = 'uncategorized';
    expect(el.mobileTransactions.map((t: any) => t.id)).toEqual(['new']);
  });

  it('says why cash is there, and leads to where it is explained', async () => {
    const el = await screen([]);
    expect(el.categoryLabel(left)).toEqual({ icon: '❔', name: 'Cash not explained yet' });
    expect(el.cashNote(left)).toBe('It counts as spending without a category until you say what it went on.');
    expect(el.cashNote({ ...left, categoryId: 'food' })).toBe('It counts in Food until you say what it went on.');
    expect(el.cashLink(left)).toBe('cash?lot=in');
    expect(el.categoryLabel(extra).name).toBe('Cash that was already there');
    expect(el.cashNote(extra)).toBe('More was paid from Robin than went into it. This makes up for it and is not income.');
    expect(el.cashLink(extra)).toBe('cash?wallet=purse');
    expect(el.categoryLabel(bread).name).toBe('Food');
  });

  it('leads to the count of a wallet, which no bank can confirm', async () => {
    const el = await screen([]);
    el.selectedAccountId = 'purse';
    el.totalBalance = 35;
    const show = async (part: any) => {
      const { render } = await import('lit');
      const box = document.createElement('div');
      render(part, box);
      return box;
    };
    for (const part of [el.renderMobileSummary(), el.renderDesktopStrip()]) {
      const box = await show(part);
      expect(box.querySelector('a')!.getAttribute('href')).toBe('cash?wallet=purse');
      expect(text(box)).toMatch(/Still in it ?€35\.00/);
      expect(text(box)).not.toMatch(/differs|Off by|Reconciled/i);
      expect(box.querySelector('input')).toBeNull();
    }
    el.selectedAccountId = 'bank';
    expect(text(await show(el.renderMobileSummary()))).toContain('Bank differs by');
  });

  it('goes on without the line when cash cannot be loaded', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const el = await screen([]);
    cashApi.get.mockRejectedValue(new Error('offline'));
    await el.loadCash();
    expect(el.wallets).toEqual([]);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});

describe('cash-teaser', () => {
  const mount = async (wallets: object[]) => {
    await import('../components/cash-teaser');
    const el = document.createElement('cash-teaser') as any;
    Object.assign(el, { wallets, categories: [{ id: 'food', name: 'Food', type: 'EXPENSE' }] });
    document.body.append(el);
    await el.updateComplete;
    return el;
  };
  const lot = (day: string, amount: number) => ({ id: day, day, left: amount, amount });
  const wallet = (id: string, lots: object[]) => ({ id, name: id, lots, often: [], entries: [], lastTime: [] });

  it('says what is not explained of the last weeks, in all wallets', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-29T12:00:00') });
    const el = await mount([wallet('a', [lot('2026-12-20', 70), lot('2026-10-01', 500)]), wallet('b', [lot('2026-12-01', 5.5)])]);
    expect(text(el.shadowRoot.querySelector('a span:nth-child(2)'))).toBe('Cash of the last 31 days: €75.50 not explained');
    expect(el.shadowRoot.querySelector('a').getAttribute('href')).toBe('cash');
    el.wallets = [wallet('a', [])];
    await el.updateComplete;
    expect(text(el.shadowRoot.querySelector('a span:nth-child(2)'))).toBe('Cash of the last 31 days: all explained');
    el.wallets = [];
    await el.updateComplete;
    expect(el.hidden).toBe(true);
    el.remove();
  });

  it('takes what was just paid, for the wallet used last on this phone', async () => {
    localStorage.setItem('priperfin_cash_wallet', 'b');
    const el = await mount([wallet('a', []), wallet('b', [])]);
    const changed = vi.fn();
    el.addEventListener('changed', changed);
    el.shadowRoot.querySelector('button').click();
    await el.updateComplete;
    const entry = el.shadowRoot.querySelector('cash-entry');
    await entry.updateComplete;
    entry.form = { ...entry.form, amount: '3', categoryId: 'food' };
    await entry.save();
    expect(cashApi.spend).toHaveBeenCalledWith('b', expect.objectContaining({ amount: 3, categoryId: 'food' }));
    expect(changed).toHaveBeenCalledOnce();
    await el.updateComplete;
    expect(entry.open).toBeNull();
    el.remove();
    localStorage.removeItem('priperfin_cash_wallet');
  });
});
