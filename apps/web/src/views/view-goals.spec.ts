import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n/i18n';

const { api, goalsApi, savingsApi, suggestionsApi } = vi.hoisted(() => ({
  api: { get: vi.fn(), patch: vi.fn(), post: vi.fn(), delete: vi.fn() },
  goalsApi: { list: vi.fn(), paid: vi.fn(), unfollow: vi.fn(), markPaid: vi.fn(), markUnpaid: vi.fn() },
  savingsApi: { get: vi.fn(), pace: vi.fn(), assign: vi.fn(), setSources: vi.fn() },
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

describe('the safety cushion as a goal', () => {
  const cushion = (over: object = {}) =>
    goal('Cushion', { isEvergreen: true, targetDate: null, targetMonths: 12, cushionMonths: 6, cushionEssential: true, ...over });

  it('says what sets its amount and leaves the rest to edit', async () => {
    const root = await mount([goal('Trip'), cushion()]);
    const card = [...root.querySelectorAll('.dg-row')].find((r) => text(r).includes('Cushion: 6 months')) as HTMLElement;
    card.click();
    await settle();
    expect(text(root.querySelector('.g-follows'))).toContain('Its amount is 6 months of the essentials, and changes with them.');
    expect(root.querySelector('.g-follows a')!.getAttribute('href')).toBe('reports?view=time');
    expect([...root.querySelectorAll('.dg-expand input:disabled')].length).toBe(1);
  });

  it('keeps its amount once it no longer follows the spending', async () => {
    const root = await mount([cushion({ cushionEssential: false })]);
    (root.querySelector('.dg-row') as HTMLElement).click();
    await settle();
    goalsApi.list.mockResolvedValue([cushion({ cushionMonths: null })]);
    const said = new Promise((r) => window.addEventListener('priperfin-notify', (e) => r((e as CustomEvent).detail.message), { once: true }));
    await press(root, 'Stop following');
    expect(goalsApi.unfollow).toHaveBeenCalledWith('Cushion');
    expect(await said).toBe('It keeps the amount it has now.');
    expect(root.querySelector('.dg-expand input:disabled')).toBeNull();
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

describe('at the pace money really arrives', () => {
  const followed = { source: 'followed', total: 2000, assigned: 0, unassigned: 2000, division: null,
    options: [{ kind: 'account', id: 's', name: 'Savings', amount: 2000, counted: true }] };
  const pace = {
    monthly: 100, months: [{ month: `${year - 1}-10`, amount: 100 }], knownFrom: `${year}-01`, forGoals: 0, exceptional: { out: 0, in: 0 }, enough: 180,
    goals: [{ goalId: 'Trip', ready: false, full: `${year + 2}-03`, late: 3, short: 0, missed: true }],
  };
  const row = (root: ShadowRoot, name: string) => [...root.querySelectorAll('.dg-row')].find((r) => text(r).includes(name));

  it('says under each goal when it is full, and once for all of them', async () => {
    savingsApi.get.mockResolvedValue(followed);
    savingsApi.pace.mockResolvedValue(pace);
    const root = await mount([goal('Trip'), goal('Bike', { savedAmount: '1000' })]);
    expect(text(row(root, 'Trip'))).toContain(`At your pace: full in March ${year + 2}, 3 months late`);
    expect(row(root, 'Trip')!.querySelector('.g-forecast.missed')).not.toBeNull();
    expect(row(root, 'Bike')!.querySelector('.g-forecast')).toBeNull(); // Full already
    expect(text(root.querySelector('savings-pace')!.shadowRoot)).toContain('You save about €100 a month');

    el.isMobile = true;
    await settle();
    expect(text([...root.querySelectorAll('.g-card')].find((c) => text(c).includes('Trip')))).toContain('3 months late');
    expect(text(root.querySelector('savings-pace')!.shadowRoot)).toContain('You save about €100 a month');
  });

  it('does not ask for a total that is typed in', async () => {
    const root = await mount([goal('Trip')]);
    expect(savingsApi.pace).not.toHaveBeenCalled();
    expect(root.querySelector('.g-forecast')).toBeNull();
  });

  it('shows the goals all the same when it cannot be told', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    savingsApi.get.mockResolvedValue(followed);
    savingsApi.pace.mockRejectedValue(new Error('no'));
    const root = await mount([goal('Trip')]);
    expect(row(root, 'Trip')).toBeTruthy();
    expect(root.querySelector('.g-forecast')).toBeNull();
    log.mockRestore();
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
