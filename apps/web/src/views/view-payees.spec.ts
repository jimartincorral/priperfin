import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n/i18n';

const { api, payeesApi, suggestionsApi } = vi.hoisted(() => ({
  api: { get: vi.fn(), post: vi.fn() },
  payeesApi: {
    getAll: vi.fn(), details: vi.fn(), propose: vi.fn(), preview: vi.fn(),
    create: vi.fn(), update: vi.fn(), remove: vi.fn(), setTidy: vi.fn(),
  },
  suggestionsApi: { getAll: vi.fn(), accept: vi.fn(), dismiss: vi.fn(), undoCategories: vi.fn() },
}));
vi.mock('../api/client', () => ({ api, payeesApi, suggestionsApi }));

const sol = { id: 'sol', name: 'Super Sol', words: ['super sol'], ibans: [], categoryId: 'food' };
const list = (extra = {}) => ({
  tidy: true,
  payees: [{ ...sol, payments: 34, last: '2026-12-12' }],
  unnamed: Array.from({ length: 30 }, (_, i) => ({ key: `kiosk ${i}`, name: `Kiosk ${i}`, payments: 30 - i, last: '2026-12-01' })),
  ...extra,
});
const details = (extra = {}) => ({
  payee: sol, key: 'super sol', name: 'Super Sol', count: 3, way: 'out', paid: 100, received: 10, notSpending: 0,
  first: '2025-11-02', last: '2026-12-12',
  years: [{ year: 2026, paid: 70, received: 10, count: 2 }, { year: 2025, paid: 30, received: 0, count: 1 }],
  months: [{ month: '2025-11', amount: 30 }, { month: '2026-12', amount: 60 }],
  usual: { amount: 33, steady: false, count: 24, months: 12 },
  categories: [{ categoryId: 'food', amount: 80 }, { categoryId: null, amount: 20 }],
  texts: [{ description: 'COMPRA TARJ 4821 SUPER SOL 0231', payments: 2 }, { description: 'SUPER SOL TOLEDO', payments: 1 }],
  payments: [
    { id: 'p2', day: '2026-12-12', amount: -70, description: 'COMPRA TARJ 4821 SUPER SOL 0231', notes: 'party', categoryId: 'food', split: false, accountName: 'Everyday', pending: false },
    { id: 'p1', day: '2025-11-02', amount: -30, description: 'SUPER SOL TOLEDO', notes: null, categoryId: null, split: false, accountName: null, pending: false },
  ],
  ...extra,
});

const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
let el: any;
let toasts: any[];
const onToast = (e: any) => toasts.push(e.detail);
const settle = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r));
  await el.updateComplete;
};
async function mount(tag: 'view-payees' | 'view-payee', query = '') {
  (window.location as any).search = query;
  if (tag === 'view-payees') await import('./view-payees');
  else await import('./view-payee');
  el = document.createElement(tag);
  document.body.append(el);
  await settle();
  return el.shadowRoot as ShadowRoot;
}
const editor = () => el.shadowRoot.querySelector('payee-editor')!.shadowRoot as ShadowRoot;
const press = async (root: ShadowRoot, label: string) => {
  const button = [...root.querySelectorAll('button')].find((b) => text(b).includes(label) || b.getAttribute('aria-label')?.includes(label));
  if (!button) throw new Error(`No button "${label}"`);
  button.click();
  await settle();
};
const enter = async (root: ShadowRoot, selector: string, value: string) => {
  const input = root.querySelector(selector) as HTMLInputElement;
  input.value = value;
  input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input'));
  await settle();
};
const save = async () => {
  editor().querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  await settle();
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-29T12:00:00') });
  i18n.setLocale('en');
  localStorage.setItem('priperfin_currency', 'EUR');
  toasts = [];
  window.addEventListener('priperfin-notify', onToast);
  api.get.mockResolvedValue([{ id: 'food', name: 'Food', icon: '🍎', type: 'EXPENSE' }]);
  suggestionsApi.getAll.mockResolvedValue({ names: [], total: 0 });
  payeesApi.getAll.mockResolvedValue(list());
  payeesApi.details.mockResolvedValue(details());
  payeesApi.preview.mockResolvedValue({ payments: 5, withoutCategory: 2, texts: [{ description: 'KIOSK 0 MADRID', payments: 5 }], taken: null });
  payeesApi.propose.mockResolvedValue({ payee: null, name: 'Kiosk 0', words: ['kiosk 0'], ibans: [], description: 'KIOSK 0 MADRID' });
});
afterEach(() => {
  window.removeEventListener('priperfin-notify', onToast);
  document.body.innerHTML = '';
  (window.location as any).search = '';
  vi.useRealTimers();
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

describe('view-payees', () => {
  it('lists those with a name and those without, and finds one', async () => {
    const root = await mount('view-payees');
    const [named, unnamed] = [...root.querySelectorAll('section')];
    expect(text(named)).toContain('Super Sol34 payments, the last on Dec 12');
    expect(named.querySelector('a')!.getAttribute('href')).toBe('payee?id=sol');
    expect(unnamed.querySelector('a')!.getAttribute('href')).toBe('payee?key=kiosk+0');
    expect(unnamed.querySelectorAll('li').length).toBeLessThan(30);
    await press(root, 'Show');
    expect(unnamed.querySelectorAll('li')).toHaveLength(30);

    await enter(root, 'input[type="search"]', 'kiosk 29');
    expect(unnamed.querySelectorAll('li')).toHaveLength(1);
    expect(text(named)).toContain('Nothing found for “kiosk 29”');
  });

  it('gives one a name and a category, and can take the category back', async () => {
    payeesApi.details.mockResolvedValue(details({ payee: null, key: 'kiosk 0' }));
    payeesApi.create.mockResolvedValue({ payee: { ...sol, id: 'new' }, categorised: { categoryId: 'food', transactionIds: ['a', 'b'] } });
    const root = await mount('view-payees');
    await press(root, 'Give it a name: Kiosk 0');
    expect(payeesApi.propose).toHaveBeenCalledWith('p2');
    expect(text(editor())).toContain('For 5 payments: “KIOSK 0 MADRID”');
    expect(text(editor())).not.toContain('without a category');

    await enter(editor(), 'input[name="name"]', ' The kiosk ');
    await enter(editor(), 'select[name="category"]', 'food');
    expect(text(editor())).toContain('Also give it to the 2 payments without a category');
    await save();
    expect(payeesApi.create).toHaveBeenCalledWith({ name: 'The kiosk', words: ['kiosk 0'], ibans: [], categoryId: 'food', categorise: true });
    expect(editor().querySelector('form')).toBeNull();
    expect(payeesApi.getAll).toHaveBeenCalledTimes(3);
    expect(toasts.at(-1).message).toBe('Saved. 2 payments now have a category.');
    toasts.at(-1).action.run();
    await settle();
    expect(suggestionsApi.undoCategories).toHaveBeenCalledWith([{ categoryId: 'food', transactionIds: ['a', 'b'] }]);
  });

  it('says when the name is there already, and when another goes by the same', async () => {
    const root = await mount('view-payees');
    await press(root, 'Give it a name: Kiosk 0');
    await enter(editor(), 'input[name="name"]', 'súper sol');
    expect(text(editor())).toContain('Super Sol is there already. This goes with it.');
    // It has a category, which this one then takes over
    expect((editor().querySelector('select[name="category"]') as HTMLSelectElement).value).toBe('food');

    payeesApi.preview.mockResolvedValue({ payments: 5, withoutCategory: 0, texts: [], taken: 'Corner shop' });
    await enter(editor(), '.word input', 'kiosk');
    await new Promise((r) => setTimeout(r, 350));
    await settle();
    expect(payeesApi.preview).toHaveBeenLastCalledWith({ words: ['kiosk'], ibans: [] });
    expect(text(editor())).toContain('Corner shop goes by the same already.');
  });

  it('keeps the form open and says why when it cannot be saved', async () => {
    payeesApi.update.mockRejectedValue(new Error('no'));
    const root = await mount('view-payees');
    await press(root, 'Change the name: Super Sol');
    expect(payeesApi.propose).not.toHaveBeenCalled();
    await save();
    expect(text(editor())).toContain('Could not save the name: no');
    await enter(editor(), '.word input', '  ');
    expect((editor().querySelector('button[type="submit"]') as HTMLButtonElement).disabled).toBe(true);
  });

  it('switches tidying off and on', async () => {
    const root = await mount('view-payees');
    const knob = () => root.querySelector('[role="switch"]') as HTMLButtonElement;
    expect(knob().getAttribute('aria-checked')).toBe('true');
    payeesApi.getAll.mockResolvedValue(list({ tidy: false }));
    knob().click();
    await settle();
    expect(payeesApi.setTidy).toHaveBeenCalledWith(false);
    expect(knob().getAttribute('aria-checked')).toBe('false');
  });
});

describe('view-payee', () => {
  it('shows what it came to, how often, what for and each payment', async () => {
    const root = await mount('view-payee', '?id=sol');
    expect(payeesApi.details).toHaveBeenCalledWith({ id: 'sol' });
    const all = text(root.querySelector('.scroll, .m-screen'));
    expect(all).toContain('€90.00');
    expect(all).toContain('This year€60.00');
    expect(all).toContain('Usuallyabout €33.00');
    expect(all).toContain('How oftenabout 2 times a month');
    expect(all).toContain('COMPRA TARJ 4821 SUPER SOL 02312 ×');
    const links = [...root.querySelectorAll('.payments a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual([expect.stringContaining('tx=p2'), expect.stringContaining('tx=p1')]);
    expect(text(links[0])).toContain('Food · Everyday');
    expect(text(links[0])).toContain('party');
    expect((root.querySelector('time-chart') as any).points).toHaveLength(2);
  });

  it('is opened by how it is shown, and moves to its name once it has one', async () => {
    const replace = vi.spyOn(window.history, 'replaceState').mockImplementation(() => undefined);
    payeesApi.details.mockResolvedValue(details({ payee: null }));
    payeesApi.create.mockResolvedValue({ payee: sol, categorised: null });
    const root = await mount('view-payee', '?key=super+sol');
    expect(payeesApi.details).toHaveBeenCalledWith({ key: 'super sol' });
    await press(root, 'Give it a name');
    await save();
    expect(replace).toHaveBeenLastCalledWith(null, '', 'payee?id=sol');
    expect(payeesApi.details).toHaveBeenLastCalledWith({ id: 'sol' });
    expect(toasts.at(-1).message).toBe('Saved');
  });

  it('asks before the name goes', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const root = await mount('view-payee', '?id=sol');
    await press(root, 'Change the name');
    await press(editor(), 'Remove the name');
    expect(confirm.mock.calls[0][0]).toContain('Remove the name Super Sol?');
    expect(payeesApi.remove).not.toHaveBeenCalled();
  });

  it('says when nothing is left of it', async () => {
    payeesApi.details.mockResolvedValue(details({ count: 0, payments: [], years: [], months: [], usual: null, texts: [], categories: [] }));
    const root = await mount('view-payee', '?id=sol');
    expect(text(root)).toContain('There are no payments of this one any more.');
    expect(root.querySelector('.empty button')).not.toBeNull();
  });
});
