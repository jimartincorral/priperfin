import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n/i18n';

const { api, budgetsApi, payeesApi } = vi.hoisted(() => ({
  api: { get: vi.fn(), post: vi.fn() },
  budgetsApi: { getReport: vi.fn() },
  payeesApi: { spending: vi.fn() },
}));
vi.mock('../api/client', () => ({ api, budgetsApi, payeesApi }));
vi.mock('../components/report-trends', () => ({}));

const places = (count: number) => ({
  total: 1000,
  count,
  items: Array.from({ length: count }, (_, i) => ({
    id: i ? null : 'sol', key: `shop ${i}`, name: i ? `Shop ${i}` : 'Super Sol', amount: i ? 200 - i : 400, payments: i ? 1 : 12,
  })),
});
const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
let el: any;
const settle = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r));
  await el.updateComplete;
};
async function mount(query = '') {
  (window.location as any).search = query;
  await import('./view-reports');
  el = document.createElement('view-reports');
  document.body.append(el);
  await settle();
  return el.shadowRoot as ShadowRoot;
}
const press = async (root: ShadowRoot, label: string) => {
  const button = [...root.querySelectorAll('button')].find((b) => text(b).startsWith(label));
  if (!button) throw new Error(`No button "${label}"`);
  button.click();
  await settle();
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-29T12:00:00') });
  i18n.setLocale('en');
  localStorage.setItem('priperfin_currency', 'EUR');
  api.get.mockResolvedValue([]);
  budgetsApi.getReport.mockResolvedValue(null);
  payeesApi.spending.mockResolvedValue(places(3));
});
afterEach(() => {
  document.body.innerHTML = '';
  (window.location as any).search = '';
  vi.useRealTimers();
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

describe('where was paid most, in Reports', () => {
  it('is looked for once it is chosen, and leads to the page of each', async () => {
    const root = await mount('?mode=month&month=11&year=2026&accountId=card');
    expect(payeesApi.spending).not.toHaveBeenCalled();
    await press(root, 'Shops and people');
    expect(payeesApi.spending).toHaveBeenCalledWith({ filterMode: 'month', month: 11, year: 2026, accountId: 'card' });
    const rows = [...root.querySelectorAll('.r-places a')];
    expect(rows.map((a) => a.getAttribute('href'))).toEqual(['payee?id=sol', 'payee?key=shop+1', 'payee?key=shop+2']);
    expect(text(rows[0])).toBe('Super Sol €400.00 40% 12 transactions');
    expect(text(rows[1])).toContain('1 transaction');
    expect(text(root)).toContain('Where you paid most');
    expect(text(root)).toContain('3 places in');

    await press(root, 'Categories');
    expect(root.querySelector('.r-places')).toBeNull();
    await press(root, 'Shops and people');
    // The same period is not asked for twice
    expect(payeesApi.spending).toHaveBeenCalledTimes(1);
  });

  it('is still there after coming back, and follows the period', async () => {
    const root = await mount('?mode=month&month=11&year=2026&by=payee');
    expect(root.querySelectorAll('.r-places li')).toHaveLength(3);
    payeesApi.spending.mockResolvedValue(places(1));
    el.month = 10;
    await el.loadData();
    await settle();
    expect(payeesApi.spending).toHaveBeenLastCalledWith({ filterMode: 'month', month: 10, year: 2026 });
    expect(root.querySelectorAll('.r-places li')).toHaveLength(1);
    expect(text(root)).toContain('1 place in');
  });

  it('starts with the first ones, and shows the rest when asked', async () => {
    payeesApi.spending.mockResolvedValue(places(40));
    const root = await mount('?by=payee');
    expect(root.querySelectorAll('.r-places li')).toHaveLength(15);
    await press(root, 'Show 25 more');
    expect(root.querySelectorAll('.r-places li')).toHaveLength(40);
  });

  it('says so when it cannot be loaded, or there is nothing', async () => {
    const said = vi.fn();
    window.addEventListener('priperfin-notify', said);
    payeesApi.spending.mockRejectedValue(new Error('no'));
    const root = await mount('?by=payee');
    expect(said.mock.calls[0][0].detail.message).toContain('no');
    expect(root.querySelector('.empty-hint')).not.toBeNull();
    window.removeEventListener('priperfin-notify', said);
  });
});
