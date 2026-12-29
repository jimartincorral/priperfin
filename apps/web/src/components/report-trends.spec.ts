import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n/i18n';

const { trendsApi, investmentsApi, bankCheckApi, cushionApi } = vi.hoisted(() => ({
  trendsApi: { getSpending: vi.fn(), getNetWorth: vi.fn() },
  investmentsApi: {
    getAll: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), setValue: vi.fn(), removeValue: vi.fn(),
    searchPayments: vi.fn(), addPayments: vi.fn(), dismissPayments: vi.fn(), removePayment: vi.fn(),
  },
  bankCheckApi: { getAll: vi.fn() },
  cushionApi: { get: vi.fn() },
}));
vi.mock('../api/client', () => ({ trendsApi, investmentsApi, bankCheckApi, cushionApi }));

const spending = {
  months: ['2026-09', '2026-10', '2026-11', '2026-12'],
  total: [900, 1000, 1100, 200],
  totalExceptional: [0, 0, 0, 0],
  uncategorized: [0, 0, 0, 0],
  uncategorizedExceptional: [0, 0, 0, 0],
  categories: [
    { id: 'food', name: 'Food', icon: '🛒', color: null, parentId: null, spent: [400, 500, 600, 100], exceptional: [0, 0, 0, 0], budgets: [null, { amount: 420, period: 'MONTHLY' }, { amount: 420, period: 'MONTHLY' }, { amount: 420, period: 'MONTHLY' }] },
    { id: 'insurance', name: 'Insurance', icon: '🛡️', color: null, parentId: null, spent: [500, 500, 500, 100], exceptional: [0, 0, 0, 0], budgets: [1, 2, 3, 4].map(() => ({ amount: 600, period: 'YEARLY' })) },
  ],
};
const point = (day: string, accounts: number, cards: number, investments: number) =>
  ({ day, total: accounts + cards + investments, accounts, cards, investments, assets: 0, loans: 0, other: 0 });
const netWorth = {
  points: [point('2026-10-31', 1000, -50, 0), point('2026-11-30', 1100, -60, 500), point('2026-12-28', 1200, -80, 600)],
  parts: [
    { kind: 'account', id: 'a', name: 'Main', values: [1000, 1100, 1200] },
    { kind: 'card', id: 'c', name: 'Visa', values: [-50, -60, -80] },
    { kind: 'account', id: 'o', name: 'Closed', values: [10, 0, 0] },
    { kind: 'investment', id: 'i', name: 'Fund', values: [0, 500, 600] },
  ],
};
const payment = (id: string, amount = -500) => ({ id, day: '2026-11-08', amount, description: `FUND ${id}`, accountName: 'Main' });
const fund = (extra = {}) => ({
  id: 'i', name: 'Fund', openingAmount: 0, openingDay: null, worth: 600, putIn: 500, gain: 100, gainRate: 0.2,
  valuedOn: '2026-12-20', values: [{ day: '2026-12-20', value: 600 }], payments: [payment('p1')], likely: [], ...extra,
});

const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
let el: any;
const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r));
  await el.updateComplete;
};
async function mount(props = {}) {
  await import('./report-trends');
  el = document.createElement('report-trends');
  Object.assign(el, props);
  document.body.append(el);
  await settle();
  return el.shadowRoot as ShadowRoot;
}
const investments = () => el.shadowRoot.querySelector('investment-list').shadowRoot as ShadowRoot;
const press = async (root: ShadowRoot, label: string) => {
  const button = [...root.querySelectorAll('button')].find((b) => text(b).includes(label) || b.title === label);
  if (!button) throw new Error(`No button "${label}"`);
  button.click();
  await settle();
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T12:00:00') });
  i18n.setLocale('en');
  localStorage.setItem('priperfin_currency', 'EUR');
  trendsApi.getSpending.mockResolvedValue(spending);
  trendsApi.getNetWorth.mockResolvedValue(netWorth);
  investmentsApi.getAll.mockResolvedValue([fund()]);
  bankCheckApi.getAll.mockResolvedValue([]);
  cushionApi.get.mockResolvedValue({ knownFrom: null, points: [], categories: [], monthly: { all: null, essential: null }, goal: null });
});
afterEach(() => {
  el?.remove();
  vi.useRealTimers();
  vi.resetAllMocks();
  vi.restoreAllMocks();
  localStorage.removeItem('priperfin_currency');
});

describe('spending over time', () => {
  it('starts with all spending, its average without the current month', async () => {
    const root = await mount();
    expect(text(root.querySelector('.spending h2'))).toBe('Spending per month');
    expect(text(root.querySelector('.spending .headline'))).toBe('€1,000.00 a month on average');
    expect([...root.querySelectorAll('.category .name')].map(text)).toEqual(['All spending', 'Food', 'Insurance']);
  });

  it('shows a category with its monthly budget as a line', async () => {
    const root = await mount();
    await press(root, 'Food');
    const chart: any = root.querySelector('time-chart');
    expect(chart.references).toEqual([
      { label: 'Average', values: [500, 500, 500, 500] },
      { label: 'Budget', values: [null, 420, 420, 420] },
    ]);
    expect(chart.points[3]).toMatchObject({ title: 'December 2026, so far', value: 100, open: true });
  });

  it('leaves an exceptional payment out of the average, and says so', async () => {
    const [food, insurance] = spending.categories;
    trendsApi.getSpending.mockResolvedValue({
      ...spending,
      totalExceptional: [0, 300, 0, 50],
      categories: [{ ...food, exceptional: [0, 300, 0, 50] }, insurance],
    });
    const root = await mount();
    await press(root, 'Food');
    expect(text(root.querySelector('.spending .headline'))).toBe('€400.00 a month on average');
    expect(text(root.querySelector('.spending'))).toContain('Without €300.00 of exceptional payments. Show them');
    expect(root.querySelector('.spending a')!.getAttribute('href')).toBe('search?exceptional=1');
    const chart: any = root.querySelector('time-chart');
    expect(chart.points.map((p: any) => [p.value, p.apart])).toEqual([[400, 0], [500, 300], [600, 0], [100, 50]]);
    expect(chart.points[1].details).toEqual([{ label: 'Exceptional', value: 300 }, { label: 'Budget', value: 420 }]);
    // Nothing of it is in the other
    await press(root, 'Insurance');
    expect(text(root.querySelector('.spending'))).not.toContain('xceptional');
  });

  it('puts a yearly budget in words: no month can be held against it', async () => {
    const root = await mount();
    await press(root, 'Insurance');
    expect((root.querySelector('time-chart') as any).references).toHaveLength(1);
    expect(text(root.querySelector('.spending'))).toContain('Budget: €600.00 a year');
  });

  it('asks again for one account, and says so', async () => {
    const root = await mount();
    el.accountId = 'a';
    el.accountName = 'Main';
    await settle();
    expect(trendsApi.getSpending.mock.calls).toEqual([[undefined], ['a']]);
    expect(text(root.querySelector('.spending'))).toContain('Only Main');
    expect(trendsApi.getNetWorth).toHaveBeenCalledTimes(1);
  });

  it('shows what went wrong', async () => {
    trendsApi.getSpending.mockRejectedValue(new Error('no connection'));
    expect(text((await mount()).querySelector('.error'))).toBe('Could not load the reports: no connection');
  });
});

it('has something to say to someone who has just started', async () => {
  trendsApi.getSpending.mockResolvedValue({ months: ['2026-12'], total: [0], totalExceptional: [0], uncategorized: [0], uncategorizedExceptional: [0], categories: [] });
  trendsApi.getNetWorth.mockResolvedValue({ points: [point('2026-12-28', 0, 0, 0)], parts: [] });
  investmentsApi.getAll.mockResolvedValue([]);
  const root = await mount();
  expect(text(root.querySelector('.spending'))).toContain('The average appears once a month is complete.');
  expect(root.textContent).toContain('No spending in this time.');
  expect(root.textContent).toContain('The chart starts once a month is complete.');
  await press(investments(), 'Add an investment');
  const editor = investments().querySelector('investment-editor')!.shadowRoot!;
  const type = (name: string, value: string) => {
    const input = editor.querySelector(`input[name="${name}"]`) as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event(input.type === 'date' ? 'change' : 'input'));
  };
  type('name', ' Fund ');
  type('value', '4615.2');
  type('opening', '4500');
  await settle();
  editor.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  await settle();
  expect(investmentsApi.create).toHaveBeenCalledWith({
    name: 'Fund', openingAmount: 4500, openingDay: null, worth: { day: '2026-12-28', value: 4615.2 },
  });
  expect(investments().querySelector('investment-editor')!.shadowRoot!.querySelector('form')).toBeNull();
});

describe('net worth', () => {
  it('shows today, the change, and what it is made of', async () => {
    const root = await mount();
    const panel = root.querySelectorAll('.d-panel')[2];
    expect(text(panel.querySelector('.headline'))).toBe('€1,720.00');
    expect(text(panel)).toContain('+€770.00 since Oct 31');
    expect([...panel.querySelectorAll('.parts li')].map((li) => [text(li.querySelector('.name')), text(li.querySelector('.figure'))])).toEqual([
      ['Main', '€1,200.00'], ['Fund', '€600.00'], ['Visa', '−€80.00'],
    ]);
    const chart: any = panel.querySelector('time-chart');
    expect(chart.points[1].title).toBe('End of November 2026');
    expect(chart.points[2].details.map((d: any) => d.label)).toEqual(['Accounts', 'Cards', 'Investments']);
  });
});

describe('investments', () => {
  it('says what was put in and what it gained', async () => {
    await mount();
    expect(text(investments().querySelector('article'))).toContain('You put in €500.00 and have gained €100.00 (20%).');
  });

  it('saves a new value and shows net worth again', async () => {
    await mount();
    await press(investments(), 'Update value');
    const input = investments().querySelector('input[name="value"]') as HTMLInputElement;
    input.value = '640.5';
    input.dispatchEvent(new Event('input'));
    await settle();
    investments().querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    expect(investmentsApi.setValue).toHaveBeenCalledWith('i', '2026-12-28', 640.5);
    expect(trendsApi.getNetWorth).toHaveBeenCalledTimes(2);
    expect(investments().querySelector('form.value')).toBeNull();
  });

  it('adds likely payments only when told to', async () => {
    investmentsApi.getAll.mockResolvedValue([fund({ likely: [payment('n1'), payment('n2')] })]);
    await mount();
    expect(text(investments().querySelector('.likely'))).toContain('2 payments look like they belong here.');
    expect(investmentsApi.addPayments).not.toHaveBeenCalled();
    await press(investments(), 'Does not belong here');
    expect(investmentsApi.dismissPayments).toHaveBeenCalledWith('i', ['n1']);
    await press(investments(), 'Add all 2');
    expect(investmentsApi.addPayments).toHaveBeenCalledWith('i', ['n1', 'n2']);
    expect(trendsApi.getSpending).toHaveBeenCalledTimes(3);
  });

  it('keeps the form open when saving fails', async () => {
    investmentsApi.setValue.mockRejectedValue(new Error('That day has not come yet'));
    await mount();
    await press(investments(), 'Update value');
    const input = investments().querySelector('input[name="value"]') as HTMLInputElement;
    input.value = '1';
    input.dispatchEvent(new Event('input'));
    investments().querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    expect(text(investments().querySelector('.error'))).toBe('Could not save: That day has not come yet');
    expect(investments().querySelector('form.value')).not.toBeNull();
  });

  it('deletes one only after asking', async () => {
    await mount();
    await press(investments(), 'Details');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await press(investments(), 'Delete');
    expect(investmentsApi.remove).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    await press(investments(), 'Delete');
    expect(investmentsApi.remove).toHaveBeenCalledWith('i');
  });
});
