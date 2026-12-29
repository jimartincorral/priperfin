import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n/i18n';

const { goalsApi } = vi.hoisted(() => ({
  goalsApi: { list: vi.fn(), follow: vi.fn(), markPaid: vi.fn(), markUnpaid: vi.fn(), remove: vi.fn() },
}));
vi.mock('../api/client', () => ({ goalsApi }));

const follows = { kind: 'bill', id: 'ins', name: 'Insurance', over: false };
const goal = (over: object = {}) => ({
  id: 'g1', name: 'Insurance', targetAmount: '620', savedAmount: '650', follows, settled: true,
  payment: { id: 't1', key: 'k', day: '2027-03-18', amount: 620, description: 'INSURER LTD' },
  ...over,
});

const text = (el: any) => el.renderRoot.textContent.replace(/\s+/g, ' ').trim();
const button = (el: any, label: string) =>
  [...el.renderRoot.querySelectorAll('button')].find(
    (b: any) => b.querySelector('span:not(.m-icon)')?.textContent.trim() === label || b.getAttribute('aria-label') === label,
  ) as HTMLButtonElement;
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
let toasts: any[];
const onToast = (e: any) => toasts.push(e.detail);

beforeEach(() => {
  vi.resetAllMocks();
  i18n.setLocale('en');
  localStorage.setItem('priperfin_currency', 'EUR');
  toasts = [];
  window.addEventListener('priperfin-notify', onToast);
});
afterEach(() => {
  window.removeEventListener('priperfin-notify', onToast);
  document.body.innerHTML = '';
});

describe('goal-questions', () => {
  beforeEach(async () => { await import('./goal-questions'); });

  it('is not there without a question', async () => {
    const el = await mount('goal-questions', { goals: [goal({ settled: false, payment: null })] });
    expect(el.hasAttribute('hidden')).toBe(true);
    expect(text(el)).toBe('');
  });

  it.each([['Yes, these savings', true], ['No, other money', false]])('sends "%s" and can take it back', async (label, fromSavings) => {
    goalsApi.markPaid.mockResolvedValue({ paidId: 'p1' });
    const el = await mount('goal-questions', { goals: [goal()] });
    const changed = vi.fn();
    el.addEventListener('changed', changed);
    button(el, label).click();
    await settle(el);
    expect(goalsApi.markPaid).toHaveBeenCalledWith('g1', { paymentId: 't1', fromSavings });
    expect(changed).toHaveBeenCalledTimes(1);

    toasts[0].action.run();
    await settle(el);
    expect(goalsApi.markUnpaid).toHaveBeenCalledWith('p1');
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it('asks only to keep it when nothing was saved, also without a payment', async () => {
    goalsApi.markPaid.mockResolvedValue({ paidId: 'p1' });
    const el = await mount('goal-questions', {
      goals: [goal({ savedAmount: '0', payment: null, follows: { ...follows, kind: 'loan', over: true } })],
    });
    expect(el.renderRoot.querySelectorAll('button').length).toBe(1);
    button(el, 'Keep it as paid').click();
    await settle(el);
    expect(goalsApi.markPaid).toHaveBeenCalledWith('g1', { fromSavings: false });
  });

  it('says why it could not, and loads again', async () => {
    goalsApi.markPaid.mockRejectedValue(new Error('The payment has changed.'));
    const el = await mount('goal-questions', { goals: [goal()] });
    const changed = vi.fn();
    el.addEventListener('changed', changed);
    button(el, 'Yes, these savings').click();
    await settle(el);
    expect(toasts).toEqual([{ message: 'Could not save: The payment has changed.' }]);
    expect(changed).toHaveBeenCalled();
  });
});

describe('paid-goals', () => {
  const paid = (id: string, over: object = {}) => ({
    id, name: 'Insurance', kind: 'bill', paidOn: '2027-03-18', amount: 620, fromSavings: 620, latest: true, ...over,
  });
  beforeEach(async () => { await import('./paid-goals'); });

  it('is folded, and not there without any', async () => {
    expect((await mount('paid-goals', { paid: [] })).hasAttribute('hidden')).toBe(true);
    const el = await mount('paid-goals', { paid: [paid('a'), paid('b', { latest: false, paidOn: '2026-03-10' })] });
    expect(text(el)).toContain('Paid (2)');
    expect(el.renderRoot.querySelector('li')).toBeNull();
    el.renderRoot.querySelector('button').click();
    await settle(el);
    expect(el.renderRoot.querySelectorAll('li').length).toBe(2);
    // Only the latest one can be taken back
    expect(el.renderRoot.querySelectorAll('[title="Not paid after all"]').length).toBe(1);
  });

  it('takes one back, and clears one only when sure', async () => {
    const el = await mount('paid-goals', { paid: [paid('a')] });
    el.renderRoot.querySelector('button').click();
    await settle(el);
    button(el, 'Not paid after all: Insurance').click();
    await settle(el);
    expect(goalsApi.markUnpaid).toHaveBeenCalledWith('a');
    expect(toasts).toEqual([{ message: 'Taken back.' }]);

    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    button(el, 'Remove from the list: Insurance').click();
    await settle(el);
    expect(goalsApi.remove).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    button(el, 'Remove from the list: Insurance').click();
    await settle(el);
    expect(goalsApi.remove).toHaveBeenCalledWith('a');
    expect(toasts.at(-1)).toEqual({ message: 'Removed from the list.' });
    vi.unstubAllGlobals();
  });
});

describe('payment-goal', () => {
  beforeEach(async () => { await import('./payment-goal'); });

  it('adds a goal, then shows what it has', async () => {
    goalsApi.list.mockResolvedValueOnce([goal()]);
    const el = await mount('payment-goal', { kind: 'loan', for: 'ins' });
    goalsApi.list.mockResolvedValue([goal({ settled: false, savedAmount: '100', follows: { ...follows, kind: 'loan' } })]);
    button(el, 'Save for the last payment').click();
    await settle(el);
    expect(goalsApi.follow).toHaveBeenCalledWith({ loanId: 'ins' });
    expect(text(el)).toContain('€100.00 of €620.00 saved for the last payment');
    expect(el.renderRoot.querySelector('a').getAttribute('href')).toBe('goals');
  });

  it('looks again for another bill, and shows nothing when it cannot tell', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    goalsApi.list.mockResolvedValue([goal()]);
    const el = await mount('payment-goal', { kind: 'bill', for: 'ins' });
    expect(text(el)).toContain('Say on Goals whether your savings paid it.');
    goalsApi.list.mockRejectedValue(new Error('offline'));
    el.for = 'tax';
    await settle(el);
    expect(text(el)).toBe('');
  });
});
