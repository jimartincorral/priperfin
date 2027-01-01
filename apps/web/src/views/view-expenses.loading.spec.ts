import { expect, it, vi } from 'vitest';

const { asked, get, waiting } = vi.hoisted(() => {
  const asked: string[] = [];
  const waiting: Array<() => void> = [];
  const get = vi.fn((path: string) => {
    asked.push(path);
    // The list stays away until the test lets it come
    return path === '/transactions' ? new Promise<never[]>(done => waiting.push(() => done([]))) : Promise.resolve([]);
  });
  return { asked, get, waiting };
});
vi.mock('../api/client', () => {
  const extra = (name: string, answer: unknown) => vi.fn(() => { asked.push(name); return Promise.resolve(answer); });
  return {
    api: { get },
    bankSyncApi: {},
    budgetsApi: { getReport: () => Promise.resolve(null) },
    recurringApi: { getOverview: extra('recurring', null) },
    suggestionsApi: { getAll: extra('suggestions', { total: 0, categorise: [] }) },
    bankCheckApi: { getAll: extra('bank-check', []) },
    loansApi: { getAll: extra('loans', []) },
    cashApi: { get: extra('cash', { wallets: [] }) },
    assetsApi: { getAll: extra('assets', []) },
    investmentsApi: {},
  };
});

it('asks for the transactions before anything they could be kept waiting by', async () => {
  await import('./view-expenses');
  const el = document.createElement('view-expenses') as any;
  const loading = el.loadData();
  await new Promise(done => setTimeout(done));
  const extras = ['recurring', 'suggestions', 'bank-check', 'loans', 'cash', 'assets'];
  expect(asked).toContain('/transactions');
  expect(asked.filter(path => extras.includes(path))).toEqual([]);
  waiting.forEach(come => come());
  await loading;
  expect(asked.filter(path => extras.includes(path)).sort()).toEqual([...extras].sort());
});
