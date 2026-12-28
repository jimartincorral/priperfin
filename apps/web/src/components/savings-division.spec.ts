import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n/i18n';

const { savingsApi, suggestionsApi } = vi.hoisted(() => ({
  savingsApi: { get: vi.fn(), setSources: vi.fn(), assign: vi.fn() },
  suggestionsApi: { dismiss: vi.fn() },
}));
vi.mock('../api/client', () => ({ savingsApi, suggestionsApi }));

const share = (goalId: string, amount: number) => ({
  goalId, name: goalId, targetAmount: 1000, savedAmount: 400, due: '2027-06-01', amount,
});
const option = (kind: string, id: string, amount: number, counted: boolean) => ({ kind, id, name: id, amount, counted });
const pot = (over: object = {}) => ({
  source: 'followed',
  total: 1500,
  assigned: 800,
  unassigned: 700,
  options: [option('account', 'Everyday', 900, false), option('account', 'Savings', 1500, true), option('investment', 'Fund', 2000, false)],
  division: { key: 'savings-division|150000', shares: [share('Trip', 600), share('Car', 100), share('Home', 0)], left: 0 },
  ...over,
});

const text = (el: any) => el.renderRoot.textContent.replace(/\s+/g, ' ').trim();
const button = (el: any, label: string) =>
  [...el.renderRoot.querySelectorAll('button')].find((b: any) => b.textContent.trim() === label) as HTMLButtonElement;
const settle = async (el: any) => {
  await new Promise((r) => setTimeout(r, 10));
  await el.updateComplete;
};
const mount = async (tag: string, props: object) => {
  const el: any = Object.assign(document.createElement(tag), props);
  document.body.append(el);
  await settle(el);
  return el;
};

beforeEach(() => {
  vi.resetAllMocks();
  i18n.setLocale('en');
  localStorage.setItem('priperfin_currency', 'EUR');
});
afterEach(() => { document.body.innerHTML = ''; });

describe('savings-division', () => {
  let toasts: any[];
  const onToast = (e: any) => toasts.push(e.detail);
  beforeEach(async () => {
    await import('./savings-division');
    toasts = [];
    window.addEventListener('priperfin-notify', onToast);
  });
  afterEach(() => window.removeEventListener('priperfin-notify', onToast));

  it('shows the goals that would get something, and the rest on request', async () => {
    const el = await mount('savings-division', { pot: pot() });
    expect(text(el)).toContain('€700.00 to divide between your goals');
    expect(text(el)).toMatch(/Has €400\.00 of €1,000\.00\. By Jun 1/);
    expect(el.renderRoot.querySelectorAll('li').length).toBe(2);
    button(el, 'Show 1 more goal').click();
    await settle(el);
    expect(el.renderRoot.querySelectorAll('li').length).toBe(3);
    expect(savingsApi.assign).not.toHaveBeenCalled();
  });

  it('divides as typed, and can be undone', async () => {
    const el = await mount('savings-division', { pot: pot() });
    const changed = vi.fn();
    el.addEventListener('changed', changed);
    const [trip, car] = el.renderRoot.querySelectorAll('input');
    const type = async (input: HTMLInputElement, value: string) => {
      input.value = value;
      input.dispatchEvent(new Event('input'));
      await settle(el);
    };
    await type(trip, '650');
    expect(text(el)).toContain('€50.00 more than there is.');
    expect(button(el, 'Divide').disabled).toBe(true);
    await type(car, '0');
    expect(text(el)).toContain('€50.00 stays without a goal.');

    button(el, 'Divide').click();
    await settle(el);
    expect(savingsApi.assign).toHaveBeenCalledWith([{ goalId: 'Trip', amount: 650 }]);
    expect(changed).toHaveBeenCalledTimes(1);
    toasts[0].action.run();
    await settle(el);
    expect(savingsApi.assign).toHaveBeenLastCalledWith([{ goalId: 'Trip', amount: 650 }], true);
  });

  it('can be put off, and says until when', async () => {
    const el = await mount('savings-division', { pot: pot() });
    button(el, 'Not now').click();
    await settle(el);
    expect(suggestionsApi.dismiss).toHaveBeenCalledWith('savings-division|150000');
    expect(toasts[0].message).toContain('when more money arrives');
    expect(savingsApi.assign).not.toHaveBeenCalled();
  });

  it('only says how much is missing', async () => {
    const el = await mount('savings-division', { pot: pot({ assigned: 1620, unassigned: -120, division: null }) });
    expect(text(el)).toContain('Your goals hold €120.00 more than you have saved');
    expect(text(el)).toContain('There is €1,500.00 in Savings.');
    expect(el.renderRoot.querySelector('button')).toBeNull();
  });

  it('is not there with nothing to say', async () => {
    const el = await mount('savings-division', { pot: pot({ source: 'typed', unassigned: -120, division: null }) });
    expect(text(el)).toBe('');
    expect(el.hasAttribute('hidden')).toBe(true);
  });
});

describe('savings-sources', () => {
  beforeEach(async () => { await import('./savings-sources'); });

  it('adds up what is ticked and saves it', async () => {
    const el = await mount('savings-sources', { pot: pot() });
    const saved = vi.fn();
    el.addEventListener('saved', saved);
    const [everyday, savings, fund] = el.renderRoot.querySelectorAll('input');
    expect([everyday.checked, savings.checked, fund.checked]).toEqual([false, true, false]);
    fund.click();
    await settle(el);
    expect(text(el)).toMatch(/Savings total ?€3,500\.00/);
    el.renderRoot.querySelector('form').dispatchEvent(new Event('submit'));
    await settle(el);
    expect(savingsApi.setSources).toHaveBeenCalledWith({ accountIds: ['Savings'], investmentIds: ['Fund'] });
    expect(saved).toHaveBeenCalled();
  });

  it('says what happens with nothing ticked, and why saving failed', async () => {
    savingsApi.setSources.mockRejectedValue(new Error('no'));
    const el = await mount('savings-sources', { pot: pot() });
    el.renderRoot.querySelectorAll('input')[1].click();
    await settle(el);
    expect(text(el)).toContain('you type in the total yourself');
    el.renderRoot.querySelector('form').dispatchEvent(new Event('submit'));
    await settle(el);
    expect(text(el)).toContain('Could not save: no');
  });
});
