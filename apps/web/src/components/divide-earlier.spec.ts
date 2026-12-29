import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n/i18n';

const { divisionsApi } = vi.hoisted(() => ({ divisionsApi: { payments: vi.fn(), divide: vi.fn(), undo: vi.fn() } }));
vi.mock('../api/client', () => ({ divisionsApi }));

const categories = [{ id: 'mobile', name: 'Mobile' }, { id: 'internet', name: 'Internet' }];
const payment = (id: string, amount: number, over: object = {}) => ({
  id, date: '2026-11-05', amount, description: `RECIBO TELCO ${id}`, title: 'Telco', usual: true, left: false,
  splits: [
    { amount: -30, categoryId: 'mobile', costObjectId: null, description: null },
    { amount: amount + 30, categoryId: 'internet', costObjectId: null, description: null },
  ],
  ...over,
});
const settle = async (el: any) => {
  await new Promise((r) => setTimeout(r, 5));
  await el.updateComplete;
};
const text = (el: any) => el.renderRoot.textContent.replace(/\s+/g, ' ').trim();
const boxes = (el: any) => [...el.renderRoot.querySelectorAll('li input')] as HTMLInputElement[];
const submit = (el: any) => el.renderRoot.querySelector('button[type="submit"]') as HTMLButtonElement;

describe('divide-earlier', () => {
  let toasts: any[];
  let events: string[];
  const onToast = (e: any) => toasts.push(e.detail);

  const mount = async (props: object = {}) => {
    await import('./divide-earlier');
    const el: any = Object.assign(document.createElement('divide-earlier'), { categories, ...props });
    for (const name of ['close', 'done', 'changed']) el.addEventListener(name, () => events.push(name));
    document.body.append(el);
    await settle(el);
    el.rule = 'r1';
    await settle(el);
    return el;
  };

  beforeEach(() => {
    vi.resetAllMocks();
    i18n.setLocale('en');
    localStorage.setItem('priperfin_currency', 'EUR');
    toasts = [];
    events = [];
    window.addEventListener('priperfin-notify', onToast);
    divisionsApi.payments.mockResolvedValue({
      rule: { id: 'r1', name: 'Telco' },
      transactions: [payment('a', -65), payment('b', -140, { usual: false }), payment('c', -66, { left: true })],
    });
    divisionsApi.divide.mockImplementation(async (_: string, transactionIds: string[]) => ({ transactionIds }));
  });
  afterEach(() => {
    window.removeEventListener('priperfin-notify', onToast);
    localStorage.removeItem('priperfin_currency');
    document.body.innerHTML = '';
  });

  it('ticks only what is of the usual size and was not left whole before', async () => {
    const el = await mount();
    expect(boxes(el).map((x) => x.checked)).toEqual([true, false, false]);
    expect(text(el)).toContain('€30.00 Mobile · €35.00 Internet');
    expect(text(el)).toContain('unusual amount');
    expect(text(el)).toContain('you left it whole');
    submit(el).click();
    await settle(el);
    expect(divisionsApi.divide).toHaveBeenCalledWith('r1', ['a']);
    expect(events).toEqual(['done']);
    expect(toasts[0].message).toBe('1 payment divided.');
    toasts[0].action.run();
    await settle(el);
    expect(divisionsApi.undo).toHaveBeenCalledWith(['a']);
    expect(events).toEqual(['done', 'changed']);
  });

  it('takes all of them, or none', async () => {
    const el = await mount();
    const all = el.renderRoot.querySelector('input[name="all"]') as HTMLInputElement;
    expect(all.indeterminate).toBe(true);
    all.dispatchEvent(new Event('change'));
    await settle(el);
    expect(submit(el).textContent!.trim()).toBe('Divide 3');
    all.dispatchEvent(new Event('change'));
    await settle(el);
    expect(submit(el).disabled).toBe(true);
  });

  it('says so when there are none, or goes away when nobody asked', async () => {
    divisionsApi.payments.mockResolvedValue({ rule: { id: 'r1', name: 'Telco' }, transactions: [] });
    expect(text(await mount())).toContain('There are no whole payments that this rule fits.');
    expect(events).toEqual([]);
    const quiet = await mount({ quiet: true });
    expect(events).toEqual(['close']);
    expect(text(quiet)).toBe('');
  });
});
