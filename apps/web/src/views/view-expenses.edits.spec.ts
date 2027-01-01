import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { api, suggestionsApi } = vi.hoisted(() => ({
  api: { get: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  suggestionsApi: { getAll: vi.fn(), similar: vi.fn() },
}));
vi.mock('../api/client', () => {
  const none = () => Promise.resolve([]);
  return {
    api,
    suggestionsApi,
    bankSyncApi: {},
    budgetsApi: { getReport: () => Promise.resolve(null) },
    recurringApi: { getOverview: () => Promise.resolve(null) },
    bankCheckApi: { getAll: none },
    loansApi: { getAll: none },
    cashApi: { get: () => Promise.resolve({ wallets: [] }) },
    assetsApi: { getAll: none },
    investmentsApi: {},
  };
});

/** An answer that comes when the test says so. */
function later<T>() {
  let come!: (value: T) => void;
  let fail!: (error: Error) => void;
  const answer = new Promise<T>((resolve, reject) => { come = resolve; fail = reject; });
  return { answer, come, fail };
}
const settle = () => vi.advanceTimersByTimeAsync(0);

const payment = (id: string, over = {}) => ({ id, date: '2026-12-01T00:00:00.000Z', amount: '-10', description: id, splits: [], ...over });

describe('edits on the Expenses screen', () => {
  let el: any;
  /** What the server would answer for the list. */
  let list: () => Promise<unknown>;
  const listsAsked = () => api.get.mock.calls.filter(([path]) => path === '/transactions').length;
  const shown = (id: string) => el.transactions.find((t: any) => t.id === id);

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    list = () => Promise.resolve([payment('a'), payment('b', { categoryId: 'food' })]);
    api.get.mockImplementation((path: string) => (path === '/transactions' ? list() : Promise.resolve([])));
    suggestionsApi.getAll.mockResolvedValue({ total: 0, categorise: [] });
    suggestionsApi.similar.mockResolvedValue({ payee: '', transactionIds: [] });
    await import('./view-expenses');
    el = document.createElement('view-expenses');
    el.notify = vi.fn();
    await el.loadData();
    vi.clearAllMocks();
  });
  afterEach(() => vi.useRealTimers());

  it('shows a category before it is saved, and does not ask for the list again', async () => {
    const saved = later<void>();
    api.patch.mockReturnValue(saved.answer);
    const done = el.updateCategory('a', 'home');
    expect(shown('a').categoryId).toBe('home');
    expect(api.patch).toHaveBeenCalledWith('/transactions/a', { categoryId: 'home' });
    saved.come();
    await done;
    expect(shown('a').categoryId).toBe('home');
    expect(listsAsked()).toBe(0);
  });

  it('puts back what could not be saved, and says so', async () => {
    api.patch.mockRejectedValue(new Error('No connection'));
    await el.updateCategory('b', 'home');
    expect(shown('b').categoryId).toBe('food');
    expect(el.notify).toHaveBeenCalledWith(expect.stringContaining('No connection'));
    expect(suggestionsApi.similar).not.toHaveBeenCalled();
  });

  it('works suggestions out again once, when the user pauses', async () => {
    api.patch.mockResolvedValue({});
    await el.updateCategory('a', 'home');
    await vi.advanceTimersByTimeAsync(2000);
    await el.updateCategory('b', 'home');
    await vi.advanceTimersByTimeAsync(2000);
    expect(suggestionsApi.getAll).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2000);
    expect(suggestionsApi.getAll).toHaveBeenCalledTimes(1);
  });

  it('does not work them out for a screen that was left', async () => {
    api.patch.mockResolvedValue({});
    document.body.append(el);
    await el.updateCategory('a', 'home');
    el.remove();
    suggestionsApi.getAll.mockClear();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(suggestionsApi.getAll).not.toHaveBeenCalled();
  });

  it('asks again for a list that was on its way when something was edited', async () => {
    const old = later<unknown>();
    const fresh = [payment('a', { categoryId: 'home' })];
    list = vi.fn().mockReturnValueOnce(old.answer).mockResolvedValue(fresh);
    api.patch.mockResolvedValue({});
    const loading = el.loadData(false, true);
    await el.updateCategory('a', 'home');
    old.come([payment('a')]);
    await loading;
    expect(listsAsked()).toBe(2);
    expect(shown('a').categoryId).toBe('home');
  });

  it('does not show an earlier list after a later one', async () => {
    const slow = later<unknown>();
    list = vi.fn().mockReturnValueOnce(slow.answer).mockResolvedValue([payment('new')]);
    const first = el.loadData();
    await el.loadData();
    expect(el.loading).toBe(false);
    slow.come([payment('old')]);
    await first;
    expect(el.transactions.map((t: any) => t.id)).toEqual(['new']);
    expect(el.loading).toBe(false);
  });

  it('takes a deleted one off at once, and brings it back when that fails', async () => {
    const gone = later<void>();
    api.delete.mockReturnValue(gone.answer);
    el.transactionToDelete = 'a';
    const done = el.confirmDelete();
    expect(el.transactionToDelete).toBeNull();
    expect(shown('a')).toBeUndefined();
    gone.fail(new Error('No connection'));
    await done;
    await settle();
    expect(shown('a')).toBeDefined();
    expect(el.notify).toHaveBeenCalledWith(expect.stringContaining('No connection'));
  });

  it('gives several a category at once', async () => {
    api.patch.mockResolvedValue({});
    el.selectedTransactions = new Set(['a', 'b']);
    const done = el.bulkUpdateCategory('home');
    expect([shown('a').categoryId, shown('b').categoryId]).toEqual(['home', 'home']);
    expect(el.selectedTransactions.size).toBe(0);
    await done;
    expect(api.patch.mock.calls.map(([path]) => path)).toEqual(['/transactions/a', '/transactions/b']);
  });
});
