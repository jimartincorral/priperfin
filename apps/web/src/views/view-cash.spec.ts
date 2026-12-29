import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n/i18n';

const { api, cashApi } = vi.hoisted(() => ({
  api: { get: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  cashApi: {
    get: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), spend: vi.fn(), explain: vi.fn(),
    count: vi.fn(), removeCount: vi.fn(), search: vi.fn(), put: vi.fn(), leaveOut: vi.fn(),
  },
}));
vi.mock('../api/client', () => ({ api, cashApi }));

const lot = (id: string, day: string, left: number, extra = {}) => ({
  id, kind: 'WITHDRAWAL', day, amount: 100, left, description: `ATM ${id}`, transactionId: `bank-${id}`, accountName: 'Everyday', ...extra,
});
const wallet = (extra = {}) => ({
  id: 'mine', name: 'Robin', categoryId: null, from: '2026-01-01', accountIds: ['bank'], held: 0, count: null,
  lots: [lot('w2', '2026-12-20', 100), lot('w1', '2026-12-02', 70)],
  entries: [
    { id: 'e1', day: '2026-12-02', amount: 30, categoryId: 'food', description: 'Bread', lot: 'w1', divided: false },
    { id: 'e2', day: '2026-11-20', amount: 12, categoryId: null, description: 'Market', lot: null, divided: true },
  ],
  lastTime: [{ amount: 80, categoryId: 'food', description: 'Market' }, { amount: 40, categoryId: 'clean', description: 'Cleaning' }],
  often: [{ amount: 1.5, categoryId: 'food', description: 'Food' }],
  since: '2026-01-01',
  went: { categories: [{ categoryId: 'food', amount: 30 }, { categoryId: null, amount: 12 }], unexplained: 170 },
  ...extra,
});
const other = wallet({ id: 'theirs', name: 'Sam', accountIds: [], lots: [], entries: [], often: [], lastTime: [], went: { categories: [], unexplained: 0 } });
const w = (id: string, day: string, amount = 50) => ({ id, day, amount, description: `CASH ${id}` });
const found = { accountId: 'card', accountName: 'Card', withdrawals: [w('c2', '2026-12-10'), w('c1', '2026-02-10', 20)] };
const overview = (extra = {}) => ({
  wallets: [wallet(), other],
  accounts: [{ id: 'bank', name: 'Everyday', walletId: 'mine' }, { id: 'card', name: 'Card', walletId: null }],
  found: [],
  ...extra,
});
const categories = [
  { id: 'food', name: 'Food', icon: '🍎', type: 'EXPENSE' },
  { id: 'clean', name: 'Cleaning', type: 'EXPENSE' },
  { id: 'pay', name: 'Salary', type: 'INCOME' },
];

const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
let el: any;
let toasts: any[];
const onToast = (e: any) => toasts.push(e.detail);
const settle = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r));
  await el.updateComplete;
};
async function mount(query = '') {
  (window.location as any).search = query;
  await import('./view-cash');
  el = document.createElement('view-cash');
  document.body.append(el);
  await settle();
  return el.shadowRoot as ShadowRoot;
}
const inside = (tag: string) => el.shadowRoot.querySelector(tag)!.shadowRoot as ShadowRoot;
const find = (root: ShadowRoot, label: string) =>
  [...root.querySelectorAll('button')].find((b) => text(b).includes(label) || b.getAttribute('aria-label')?.includes(label));
const press = async (root: ShadowRoot, label: string) => {
  const button = find(root, label);
  if (!button) throw new Error(`No button "${label}"`);
  button.click();
  await settle();
};
const submit = async (root: ShadowRoot) => {
  root.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  await settle();
};
const enter = async (root: ShadowRoot, selector: string, value: string) => {
  const input = root.querySelector(selector) as HTMLInputElement;
  if (!input) throw new Error(`No field "${selector}"`);
  input.value = value;
  input.dispatchEvent(new Event(input.tagName === 'SELECT' || input.type === 'date' ? 'change' : 'input'));
  await settle();
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-29T12:00:00') });
  i18n.setLocale('en');
  localStorage.setItem('priperfin_currency', 'EUR');
  toasts = [];
  window.addEventListener('priperfin-notify', onToast);
  api.get.mockResolvedValue(categories);
  cashApi.get.mockResolvedValue(overview());
});
afterEach(() => {
  el?.remove();
  window.removeEventListener('priperfin-notify', onToast);
  (window.location as any).search = '';
  vi.useRealTimers();
  vi.resetAllMocks();
  vi.restoreAllMocks();
  localStorage.removeItem('priperfin_currency');
  localStorage.removeItem('priperfin_cash_wallet');
});

describe('without a wallet', () => {
  it('says what was found, and sets one up with those accounts', async () => {
    cashApi.get.mockResolvedValue(overview({ wallets: [], accounts: [{ id: 'bank', name: 'Everyday', walletId: null }, { id: 'card', name: 'Card', walletId: null }], found: [found] }));
    const root = await mount();
    expect(text(root.querySelector('.intro'))).toContain('Found in the last 12 months: 2 withdrawals, €70.00 in all.');
    await press(root, 'Set up a wallet');
    const form = inside('wallet-editor');
    expect([...form.querySelectorAll('.check')].map(text)).toEqual(['EverydayNo withdrawals found', 'Card2 withdrawals · €70.00']);
    expect([...form.querySelectorAll('input[type=checkbox]')].map((c: any) => c.checked)).toEqual([false, true]);
    await enter(form, '[name=since]', 'month');
    expect(text(form.querySelectorAll('.check')[1])).toContain('1 withdrawal · €50.00');
    await enter(form, '[name=name]', ' Robin ');
    await enter(form, '[name=category]', 'food');
    cashApi.create.mockResolvedValue({ id: 'mine', added: 1 });
    cashApi.get.mockResolvedValue(overview());
    await submit(form);
    expect(cashApi.create).toHaveBeenCalledWith({ name: 'Robin', accountIds: ['card'], categoryId: 'food', from: '2026-12-01' });
    expect(toasts).toEqual([{ message: 'Robin is ready. 1 withdrawal went in.' }]);
    expect(text(root.querySelector('.headline'))).toBe('€170.00 not explained yet');
  });

  it('opens the form for who comes from a suggestion', async () => {
    cashApi.get.mockResolvedValue(overview({ wallets: [], found: [found] }));
    await mount('?setup');
    expect(text(inside('wallet-editor').querySelector('h2'))).toBe('A wallet for cash');
  });

  it('says that it could not be loaded', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    cashApi.get.mockRejectedValue(new Error('offline'));
    const root = await mount();
    expect(text(root.querySelector('[role=alert]'))).toBe('Could not load your cash: offline');
  });
});

describe('what a withdrawal went on', () => {
  it('starts with all of it for one category', async () => {
    const root = await mount();
    expect(text(root.querySelector('.headline'))).toBe('€170.00 not explained yet');
    const lots = inside('cash-lots');
    expect([...lots.querySelectorAll('.lot')].map(text)).toEqual([
      expect.stringMatching(/^ATM w2 .*Everyday ?€100\.00/),
      expect.stringMatching(/^ATM w1 .*€70\.00 of €100\.00 not explained ?€70\.00/),
    ]);
    await press(lots, 'ATM w1');
    expect((lots.querySelector('.amount') as HTMLInputElement).value).toBe('70');
    expect((find(lots, 'Save') as HTMLButtonElement).disabled).toBe(true);
    await enter(lots, '.category', 'food');
    await submit(lots);
    expect(cashApi.explain).toHaveBeenCalledWith('mine', 'w1', [{ amount: 70, categoryId: 'food' }]);
    expect(toasts[0].message).toBe('Explained: €70.00');
    expect(lots.querySelector('form')).toBeNull();
    expect(cashApi.get).toHaveBeenCalledTimes(2);
  });

  it('can be several things, with a new line for what is left', async () => {
    await mount();
    const lots = inside('cash-lots');
    await press(lots, 'ATM w2');
    await enter(lots, '.amount', '30');
    await enter(lots, '.category', 'food');
    expect(text(lots.querySelector('[role=status]'))).toBe('€70.00 stays not explained');
    await press(lots, 'Another category');
    const second = lots.querySelectorAll('.row')[1];
    expect((second.querySelector('.amount') as HTMLInputElement).value).toBe('70');
    const amount = second.querySelector('.amount') as HTMLInputElement;
    amount.value = '80';
    amount.dispatchEvent(new Event('input'));
    await settle();
    expect(text(lots.querySelector('[role=status]'))).toBe('€10.00 too much');
    expect((find(lots, 'Save') as HTMLButtonElement).disabled).toBe(true);
    await press(lots, 'Remove this line 2');
    await submit(lots);
    expect(cashApi.explain).toHaveBeenCalledWith('mine', 'w2', [{ amount: 30, categoryId: 'food' }]);
  });

  it('is offered as last time with one tap', async () => {
    await mount();
    const lots = inside('cash-lots');
    await press(lots, 'ATM w2');
    await press(lots, 'Same as last time');
    await submit(lots);
    expect(cashApi.explain).toHaveBeenCalledWith('mine', 'w2', [
      { amount: 66.66, categoryId: 'food', description: 'Market' },
      { amount: 33.34, categoryId: 'clean', description: 'Cleaning' },
    ]);
  });

  it('opens where a link leads, in the wallet it is in', async () => {
    cashApi.get.mockResolvedValue(overview({ wallets: [other, wallet()] }));
    const root = await mount('?lot=w1');
    expect(text(root.querySelector('.pick.selected'))).toBe('Robin');
    expect(text(inside('cash-lots').querySelector('.open .name'))).toBe('ATM w1');
  });

  it('keeps what was typed when it could not be saved', async () => {
    cashApi.explain.mockRejectedValue(new Error('no'));
    await mount();
    const lots = inside('cash-lots');
    await press(lots, 'ATM w1');
    await enter(lots, '.category', 'food');
    await submit(lots);
    expect(text(lots.querySelector('[role=alert]'))).toBe('Could not save: no');
    expect((lots.querySelector('.amount') as HTMLInputElement).value).toBe('70');
  });

  it('folds away the old ones', async () => {
    const lots = ['2026-12-20', '2026-09-01', '2026-08-01', '2026-07-01', '2026-06-01'].map((d) => lot(d, d, 10));
    cashApi.get.mockResolvedValue(overview({ wallets: [wallet({ lots })] }));
    await mount();
    const root = inside('cash-lots');
    expect(root.querySelectorAll('.lot')).toHaveLength(3);
    await press(root, 'Show 2 older ones, €20.00');
    expect(root.querySelectorAll('.lot')).toHaveLength(5);
  });
});

describe('a withdrawal that is in the wrong place', () => {
  it('is taken out, and put back with undo', async () => {
    await mount();
    const lots = inside('cash-lots');
    await press(lots, 'ATM w2');
    await press(lots, 'Not a withdrawal');
    expect(cashApi.leaveOut).toHaveBeenCalledWith(['bank-w2']);
    toasts[0].action.run();
    await settle();
    expect(cashApi.put).toHaveBeenCalledWith('mine', ['bank-w2']);
  });

  it('asks first when something was already said about it', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    await mount();
    const lots = inside('cash-lots');
    await press(lots, 'ATM w1');
    await press(lots, 'Not a withdrawal');
    expect(cashApi.leaveOut).not.toHaveBeenCalled();
    await press(lots, 'Not a withdrawal');
    expect(cashApi.leaveOut).toHaveBeenCalledWith(['bank-w1']);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(toasts[0].action).toBeUndefined();
  });

  it('goes into the wallet of who made it', async () => {
    await mount();
    const lots = inside('cash-lots');
    await press(lots, 'ATM w2');
    await press(lots, 'Into Sam');
    expect(cashApi.put).toHaveBeenCalledWith('theirs', ['bank-w2']);
    toasts[0].action.run();
    await settle();
    expect(cashApi.put).toHaveBeenLastCalledWith('mine', ['bank-w2']);
  });
});

describe('what was paid', () => {
  it('needs an amount and a category, or one tap for what is usual', async () => {
    const root = await mount();
    await press(root, 'Paid in cash');
    const form = inside('cash-entry');
    expect((find(form, 'Save') as HTMLButtonElement).disabled).toBe(true);
    await press(form, '€1.50');
    await submit(form);
    expect(cashApi.spend).toHaveBeenCalledWith('mine', { amount: 1.5, categoryId: 'food', day: '2026-12-29' });
    expect(toasts[0].message).toBe('€1.50 for Food');
    expect(localStorage.getItem('priperfin_cash_wallet')).toBe('mine');
    expect(form.querySelector('form')).toBeNull();
  });

  it('can be from the wallet of someone else, on another day', async () => {
    const root = await mount();
    await press(root, 'Paid in cash');
    const form = inside('cash-entry');
    await enter(form, '[name=amount]', '12.5');
    await enter(form, '[name=category]', 'clean');
    await enter(form, '[name=note]', 'Windows');
    await enter(form, '[name=wallet]', 'theirs');
    await enter(form, '[name=day]', '2026-12-24');
    await submit(form);
    expect(cashApi.spend).toHaveBeenCalledWith('theirs', { amount: 12.5, categoryId: 'clean', day: '2026-12-24', description: 'Windows' });
  });

  it('is changed as the transaction it is', async () => {
    const root = await mount();
    await press(root, 'Change: Bread');
    const form = inside('cash-entry');
    // Its day is that of the withdrawal
    expect(form.querySelector('[name=day]')).toBeNull();
    expect((form.querySelector('[name=note]') as HTMLInputElement).value).toBe('Bread');
    await enter(form, '[name=amount]', '25');
    await submit(form);
    expect(api.patch).toHaveBeenCalledWith('/transactions/e1', { amount: -25, categoryId: 'food', description: 'Bread', date: '2026-12-02' });
  });

  it('is deleted, and entered again with undo', async () => {
    const root = await mount();
    await press(root, 'Change: Bread');
    await press(inside('cash-entry'), 'Delete');
    expect(api.delete).toHaveBeenCalledWith('/transactions/e1');
    toasts[0].action.run();
    await settle();
    expect(cashApi.explain).toHaveBeenCalledWith('mine', 'w1', [{ amount: 30, categoryId: 'food', description: 'Bread' }]);
  });

  it('is changed on Expenses once it is split', async () => {
    const root = await mount();
    const split = [...root.querySelectorAll('.entry')].find((li) => text(li).includes('Market'))!;
    expect(split.querySelector('button')).toBeNull();
    expect(split.querySelector('a')!.getAttribute('href')).toContain('tx=e2');
  });

  it('adds up per category, next to what is not explained', async () => {
    const root = await mount();
    expect([...root.querySelectorAll('.went li')].map(text)).toEqual(['🍎Food €30.00', '💶Uncategorized €12.00', '❔Not explained yet €170.00']);
  });
});

describe('counting', () => {
  it('says what it is for, then what is still there', async () => {
    await mount();
    const root = inside('cash-count');
    expect(text(root)).toContain('What is still in the wallet is not spent.');
    await press(root, 'Count it');
    await enter(root, '[name=amount]', '0');
    cashApi.get.mockResolvedValue(overview({ wallets: [wallet({ held: 35, count: { day: '2026-12-28', amount: 45 } }), other] }));
    await submit(root);
    expect(cashApi.count).toHaveBeenCalledWith('mine', '2026-12-29', 0);
    expect([...root.querySelectorAll('dl > div')].map(text)).toEqual(['Still in it€35.00', expect.stringMatching(/^Counted on .*€45\.00$/)]);
    await press(root, 'Forget this count');
    expect(cashApi.removeCount).toHaveBeenCalledWith('mine', '2026-12-28');
  });
});

describe('withdrawals in no wallet', () => {
  it('go into a wallet, and from then on by themselves', async () => {
    cashApi.get.mockResolvedValue(overview({ found: [found] }));
    const root = await mount();
    expect(text(root)).toContain('From Card: 2 payments look like cash withdrawals');
    await press(root, 'Into Sam');
    expect(cashApi.update).toHaveBeenCalledWith('theirs', { name: 'Sam', categoryId: null, accountIds: ['card'] });
    expect(cashApi.put).toHaveBeenCalledWith('theirs', ['c2', 'c1']);
  });

  it('only go into the wallet their account belongs to', async () => {
    cashApi.get.mockResolvedValue(overview({ found: [{ ...found, accountId: 'bank' }] }));
    const root = await mount();
    expect(find(root, 'Into Sam')).toBeUndefined();
    await press(root, 'Into Robin');
    expect(cashApi.update).not.toHaveBeenCalled();
    expect(cashApi.put).toHaveBeenCalledWith('mine', ['c2', 'c1']);
  });

  it('are not asked about again once they are none', async () => {
    cashApi.get.mockResolvedValue(overview({ found: [found] }));
    const root = await mount();
    await press(root, 'Not withdrawals');
    expect(cashApi.leaveOut).toHaveBeenCalledWith(['c2', 'c1']);
  });

  it('can be searched for', async () => {
    cashApi.search.mockResolvedValue([{ id: 'x', day: '2026-12-05', amount: 40, description: 'BIZUM', accountName: 'Card' }]);
    const root = await mount();
    await press(root, 'Is one missing?');
    await press(root, 'Put it into the wallet: BIZUM');
    expect(cashApi.put).toHaveBeenCalledWith('mine', ['x']);
    toasts[0].action.run();
    await settle();
    expect(cashApi.leaveOut).toHaveBeenCalledWith(['x']);
  });
});

describe('the wallet itself', () => {
  it('says whose withdrawals go in, also when it takes them from another', async () => {
    const root = await mount('?wallet=theirs');
    expect(text(root.querySelector('.pick.selected'))).toBe('Sam');
    expect(text(inside('cash-lots'))).toContain('Nothing has gone into this wallet yet.');
    await press(root, 'Change the wallet');
    const form = inside('wallet-editor');
    expect(form.querySelector('[name=since]')).toBeNull();
    expect(text(form.querySelector('.check'))).toBe('EverydayNow go into Robin');
    const box = form.querySelector('input[value=bank]') as HTMLInputElement;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    await settle();
    await submit(form);
    expect(cashApi.update).toHaveBeenCalledWith('theirs', { name: 'Sam', accountIds: ['bank'], categoryId: null });
  });

  it('is removed only after asking', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    const root = await mount();
    await press(root, 'Change the wallet: Robin');
    await press(inside('wallet-editor'), 'Remove the wallet');
    expect(cashApi.remove).not.toHaveBeenCalled();
    cashApi.get.mockResolvedValue(overview({ wallets: [other] }));
    await press(inside('wallet-editor'), 'Remove the wallet');
    expect(ask.mock.calls[0][0]).toContain('Remove Robin?');
    expect(cashApi.remove).toHaveBeenCalledWith('mine');
    expect(text(root.querySelector('.d-panel h2'))).toBe('Sam');
  });
});
