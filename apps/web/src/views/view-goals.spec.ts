import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n/i18n';

const { api, goalsApi, savingsApi, suggestionsApi } = vi.hoisted(() => ({
  api: { get: vi.fn(), patch: vi.fn(), post: vi.fn(), delete: vi.fn() },
  goalsApi: { list: vi.fn(), paid: vi.fn(), unfollow: vi.fn(), markPaid: vi.fn(), markUnpaid: vi.fn() },
  savingsApi: { get: vi.fn(), assign: vi.fn(), setSources: vi.fn() },
  suggestionsApi: { dismiss: vi.fn() },
}));
vi.mock('../api/client', () => ({ api, goalsApi, savingsApi, suggestionsApi }));

const year = new Date().getFullYear();
const goal = (id: string, over: object = {}) => ({
  id, name: id, targetAmount: '1000', savedAmount: '0', startDate: `${year - 1}-01-01T00:00:00.000Z`,
  targetDate: `${year + 1}-12-01T00:00:00.000Z`, categoryId: null, isEvergreen: false, targetMonths: null,
  follows: null, payment: null, settled: false, ...over,
});
const car = (over: object = {}) => goal('Car', { follows: { kind: 'loan', id: 'l1', name: 'Car loan', over: false }, ...over });
const paidCar = car({
  savedAmount: '900', settled: true, targetDate: `${year - 1}-06-01T00:00:00.000Z`,
  payment: { id: 't1', key: 'k', day: `${year - 1}-06-01`, amount: 1000, description: 'LOAN' },
});

const text = (el: Element | ShadowRoot | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
let el: any;
const settle = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r));
  await el.updateComplete;
};
async function mount(goals: object[]) {
  goalsApi.list.mockResolvedValue(goals);
  await import('./view-goals');
  el = document.createElement('view-goals');
  document.body.append(el);
  await settle();
  return el.shadowRoot as ShadowRoot;
}
const press = async (root: ShadowRoot, label: string) => {
  const button = [...root.querySelectorAll('button')].find((b) => text(b).includes(label));
  if (!button) throw new Error(`No button "${label}"`);
  button.click();
  await settle();
};
const strip = (root: ShadowRoot, label: string) =>
  text([...root.querySelectorAll('.d-strip-cell')].find((c) => text(c).includes(label)));

beforeEach(() => {
  vi.resetAllMocks();
  i18n.setLocale('en');
  localStorage.clear();
  localStorage.setItem('priperfin_currency', 'EUR');
  api.get.mockResolvedValue([]);
  goalsApi.paid.mockResolvedValue([]);
  savingsApi.get.mockResolvedValue({ source: 'typed', total: 2000, assigned: 0, unassigned: 2000, options: [], division: null });
  vi.stubGlobal('confirm', () => true);
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('a goal that follows a payment', () => {
  it('shows where its amount and date come from, and keeps them locked', async () => {
    const root = await mount([goal('Trip'), car()]);
    const card = [...root.querySelectorAll('.dg-row')].find((r) => text(r).includes('Car')) as HTMLElement;
    expect(text(card)).toContain('Last payment');
    card.click();
    await settle();
    expect(text(root.querySelector('.g-follows'))).toContain('come from the last payment of the loan Car loan');
    expect(root.querySelector('.g-follows a')!.getAttribute('href')).toBe('loans?loan=l1');
    expect([...root.querySelectorAll('.dg-expand input:disabled')].length).toBe(2);
  });

  it('can be edited again once it no longer follows', async () => {
    const root = await mount([car()]);
    (root.querySelector('.dg-row') as HTMLElement).click();
    await settle();
    goalsApi.list.mockResolvedValue([goal('Car')]);
    await press(root, 'Stop following');
    expect(goalsApi.unfollow).toHaveBeenCalledWith('Car');
    expect(root.querySelector('.dg-expand')).not.toBeNull();
    expect(root.querySelectorAll('.dg-expand input:disabled').length).toBe(0);
    expect(root.querySelector('.g-follows')).toBeNull();
  });

  it('makes a copy that is a goal of its own', async () => {
    const root = await mount([car()]);
    (root.querySelector('.dg-row') as HTMLElement).click();
    await settle();
    await press(root, 'Duplicate');
    expect(root.querySelector('.modal')).not.toBeNull();
    await press(root, 'Save');
    expect(api.post).toHaveBeenCalledWith('/savings-goals', expect.not.objectContaining({ follows: expect.anything() }));
  });
});

describe('a goal that was paid', () => {
  it('asks about it, and no longer counts as behind or as money to save', async () => {
    const root = await mount([paidCar]);
    expect(text(root.querySelector('goal-questions')!.shadowRoot)).toContain('Did these savings pay it?');
    expect(strip(root, 'Left to reach')).toContain('€0.00');
    expect(root.querySelector('.dg-card.behind')).toBeNull();
    expect(text(root.querySelector('.dg-row'))).toContain('Paid?');
  });

  it('keeps its savings when everything is divided again', async () => {
    const root = await mount([goal('Trip', { targetAmount: '5000', savedAmount: '300' }), paidCar]);
    el.showDistributeMenu = 'all';
    el.handleDistribute('byDate');
    await settle();
    await settle();
    const sent = api.patch.mock.calls.map(([path, body]) => [path, body.savedAmount]);
    // 2,000 in all, of which 900 is what the paid one is asked about
    expect(sent).toEqual([['/savings-goals/Trip', 0], ['/savings-goals/Trip', 1400]]);
    expect(root).toBeTruthy();
  });
});

describe('on the phone', () => {
  it('opens a goal at the top and goes back to where the list was', async () => {
    const root = await mount([goal('Trip'), car()]);
    const pane = document.body as HTMLElement;
    el.isMobile = true;
    await settle();
    pane.scrollTop = 240;
    (root.querySelector('.g-card') as HTMLElement).click();
    await settle();
    expect(pane.scrollTop).toBe(0);
    pane.scrollTop = 50;
    el.showGoalForm = true; // Editing it, and then closing the goal
    await settle();
    expect(pane.scrollTop).toBe(0);
    el.showGoalForm = false;
    el.detailGoalId = null;
    await settle();
    expect(pane.scrollTop).toBe(240);
  });
});
