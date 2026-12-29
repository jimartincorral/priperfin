import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n/i18n';

const { api, divisionsApi } = vi.hoisted(() => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  divisionsApi: { forPayment: vi.fn(), payments: vi.fn(), divide: vi.fn(), undo: vi.fn() },
}));
vi.mock('../api/client', () => ({ api, divisionsApi }));

const categories = [
  { id: 'mobile', name: 'Mobile', type: 'EXPENSE' },
  { id: 'internet', name: 'Internet', type: 'EXPENSE' },
];
const payment = {
  id: 't1', date: '2026-12-05T00:00:00.000Z', amount: '-65', description: 'RECIBO TELCO 0231', title: 'Telco', categoryId: 'internet',
};
const split = (amount: number | string, categoryId: string, exceptional = false) => ({ amount, categoryId, costObjectId: null, description: null, exceptional });
const rule = {
  id: 'r1', name: 'Telco',
  parts: [
    { kind: 'AMOUNT', value: 30, categoryId: 'mobile', costObjectId: null, description: null },
    { kind: 'REST', value: null, categoryId: 'internet', costObjectId: null, description: null },
  ],
};

const settle = async (el: any) => {
  await new Promise((r) => setTimeout(r, 5));
  await el.updateComplete;
};
const text = (el: any) => el.renderRoot.textContent.replace(/\s+/g, ' ').trim();
const button = (el: any, label: string) =>
  [...el.renderRoot.querySelectorAll('button')].find((b: any) => (b.querySelector('span:last-child') ?? b).textContent.trim() === label) as HTMLButtonElement;
const all = (el: any, name: string) => [...el.renderRoot.querySelectorAll(`[name="${name}"]`)] as HTMLInputElement[];
const type = async (el: any, name: string, at: number, value: string, event = 'input') => {
  const field = all(el, name)[at];
  field.value = value;
  field.dispatchEvent(new Event(event));
  await settle(el);
};
const tick = async (el: any) => {
  const [box] = all(el, 'always');
  box.checked = true;
  box.dispatchEvent(new Event('change'));
  await settle(el);
};

describe('split-transaction-modal', () => {
  let toasts: any[];
  let saved: any[];
  const onToast = (e: any) => toasts.push(e.detail);

  const mount = async (transaction: object = payment, props: object = {}) => {
    await import('./split-transaction-modal');
    const el: any = Object.assign(document.createElement('split-transaction-modal'), { categories, ...props });
    el.addEventListener('save', (e: any) => saved.push(e.detail));
    document.body.append(el);
    // As on Expenses: it is always on the page, and opens later
    await settle(el);
    Object.assign(el, { open: true, transaction });
    await settle(el);
    await settle(el);
    expect(text(el)).not.toMatch(/[{}]|divide\./);
    return el;
  };

  beforeEach(() => {
    vi.resetAllMocks();
    i18n.setLocale('en');
    localStorage.setItem('priperfin_currency', 'EUR');
    toasts = [];
    saved = [];
    window.addEventListener('priperfin-notify', onToast);
    divisionsApi.forPayment.mockResolvedValue({ rule: null, splits: null, words: 'recibo telco' });
    api.post.mockResolvedValue({ id: 'new-rule' });
  });
  afterEach(() => {
    window.removeEventListener('priperfin-notify', onToast);
    localStorage.removeItem('priperfin_currency');
    document.body.innerHTML = '';
  });

  it('gives what is left to the part that was not said, and saves with the sign of the payment', async () => {
    const el = await mount();
    expect(text(el)).toContain('Telco');
    expect(text(el)).toContain('−€65.00');
    const save = button(el, 'Save');
    expect(save.disabled).toBe(true);
    await type(el, 'amount', 1, '30');
    expect(all(el, 'amount').map((x) => x.value)).toEqual(['35', '30']);
    await type(el, 'category', 1, 'mobile', 'change');
    expect(save.disabled).toBe(false);
    save.click();
    await settle(el);
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.post).toHaveBeenCalledWith('/transactions/t1/splits', { splits: [split(-35, 'internet'), split(-30, 'mobile')] });
    expect(saved).toEqual([{ transactionId: 't1', ruleId: null }]);
    expect(toasts[0].message).toBe('Divided.');
  });

  it('says when the parts are too much', async () => {
    const el = await mount();
    await type(el, 'amount', 0, '40');
    await type(el, 'amount', 1, '30');
    expect(text(el)).toContain('€5.00 too much');
    expect(button(el, 'Save').disabled).toBe(true);
    await type(el, 'amount', 1, '20');
    expect(text(el)).toContain('€5.00 left to divide');
  });

  it('makes a rule first, then divides', async () => {
    const el = await mount();
    await type(el, 'amount', 1, '13');
    await type(el, 'category', 1, 'mobile', 'change');
    await tick(el);
    expect(text(el)).toContain('Here the bank wrote “RECIBO TELCO 0231”.');
    expect(all(el, 'kind').map((x) => x.value)).toEqual(['REST', 'AMOUNT']);
    expect(all(el, 'kind')[1].textContent).toContain('20\u00a0% of the total');
    await type(el, 'kind', 1, 'PERCENT', 'change');
    await type(el, 'words', 0, ' telco ');
    button(el, 'Save').click();
    await settle(el);
    expect(api.post.mock.calls.map(([url]) => url)).toEqual(['/rules', '/transactions/t1/splits']);
    expect(api.post.mock.calls[0][1]).toEqual({
      name: 'telco → Internet + Mobile',
      mode: 'AUTO_APPLY',
      conditionsJson: JSON.stringify({ operator: 'AND', conditions: [{ field: 'description', operator: 'contains', value: 'telco' }] }),
      parts: [
        { kind: 'REST', value: null, categoryId: 'internet', costObjectId: null, description: null },
        { kind: 'PERCENT', value: 20, categoryId: 'mobile', costObjectId: null, description: null },
      ],
    });
    expect(saved).toEqual([{ transactionId: 't1', ruleId: 'new-rule' }]);
    expect(toasts[0].message).toMatch(/divided by themselves/);
  });

  it('changes nothing when the rule is refused, and makes it only once', async () => {
    const el = await mount();
    await type(el, 'amount', 1, '30');
    await tick(el);
    api.post.mockRejectedValueOnce(new Error('A similar rule already exists'));
    button(el, 'Save').click();
    await settle(el);
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(text(el)).toContain('A similar rule already exists');
    expect(saved).toEqual([]);
    // The rule works out, dividing does not: the next time it is changed, not made again
    api.post.mockResolvedValueOnce({ id: 'r9' }).mockRejectedValueOnce(new Error('offline'));
    button(el, 'Save').click();
    await settle(el);
    button(el, 'Save').click();
    await settle(el);
    expect(api.patch).toHaveBeenCalledWith('/rules/r9', { parts: expect.any(Array) });
    expect(saved).toEqual([{ transactionId: 't1', ruleId: 'r9' }]);
  });

  it('needs words for a new rule, and parts a rule can have', async () => {
    const el = await mount();
    await type(el, 'amount', 1, '30');
    await tick(el);
    await type(el, 'words', 0, '  ');
    expect(button(el, 'Save').disabled).toBe(true);
    await type(el, 'words', 0, 'telco');
    expect(button(el, 'Save').disabled).toBe(false);
    await type(el, 'amount', 1, '-5');
    expect(text(el)).toContain('A rule cannot include a discount');
    expect(button(el, 'Save').disabled).toBe(true);
  });

  it('starts as its rule says, and can change that rule', async () => {
    divisionsApi.forPayment.mockResolvedValue({ rule, splits: [split(-30, 'mobile'), split(-35, 'internet')], words: null });
    const el = await mount();
    expect(text(el)).toContain('Filled in as the rule “Telco” says.');
    expect(all(el, 'amount').map((x) => x.value)).toEqual(['30', '35']);
    expect(button(el, 'Save').disabled).toBe(false);
    await type(el, 'amount', 0, '25');
    expect(all(el, 'amount')[1].value).toBe('40');
    expect(text(el)).toContain('Changes the rule “Telco”.');
    await tick(el);
    expect(all(el, 'words')).toHaveLength(0);
    button(el, 'Save').click();
    await settle(el);
    expect(api.patch).toHaveBeenCalledWith('/rules/r1', {
      parts: [{ ...rule.parts[0], value: 25 }, rule.parts[1]],
    });
    expect(saved).toEqual([{ transactionId: 't1', ruleId: 'r1' }]);
  });

  it('says when the amounts of the rule do not fit', async () => {
    divisionsApi.forPayment.mockResolvedValue({ rule, splits: null, words: null });
    const el = await mount({ ...payment, amount: '-20' });
    expect(text(el)).toContain('leave nothing for the rest here');
    // Its categories stay, the part that takes the rest first; the amounts are for the user to say
    await type(el, 'amount', 1, '5');
    button(el, 'Save').click();
    await settle(el);
    expect(api.post).toHaveBeenCalledWith('/transactions/t1/splits', { splits: [split(-15, 'internet'), split(-5, 'mobile')] });
  });

  it('shows a divided payment, changes it, or makes it whole with an undo', async () => {
    divisionsApi.forPayment.mockResolvedValue({ rule, splits: [split(-30, 'mobile'), split(-35, 'internet')], words: null });
    const divided = { ...payment, dividedByRuleId: 'r1', splits: [split('-20', 'mobile'), split('-45', 'internet')] };
    const el = await mount(divided);
    expect(text(el)).toContain('The rule “Telco” divided it.');
    expect(all(el, 'amount').map((x) => x.value)).toEqual(['20', '45']);
    button(el, 'Save').click();
    await settle(el);
    expect(api.put).toHaveBeenCalledWith('/transactions/t1/splits', { splits: [split(-20, 'mobile'), split(-45, 'internet')] });

    const changed = vi.fn();
    el.addEventListener('changed', changed);
    button(el, 'Make it whole again').click();
    await settle(el);
    expect(api.delete).toHaveBeenCalledWith('/transactions/t1/splits');
    toasts.at(-1).action.run();
    await settle(el);
    expect(api.post).toHaveBeenCalledWith('/transactions/t1/splits', { splits: [split(-20, 'mobile'), split(-45, 'internet')] });
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('marks a part as exceptional, and shows the mark that is there', async () => {
    const el = await mount();
    await type(el, 'amount', 1, '30');
    expect(all(el, 'exceptional')).toHaveLength(0);
    button(el, 'Notes and exceptional parts').click();
    await settle(el);
    all(el, 'exceptional')[1].click();
    await settle(el);
    button(el, 'Save').click();
    await settle(el);
    expect(api.post).toHaveBeenCalledWith('/transactions/t1/splits', {
      splits: [split(-35, 'internet'), { ...split(-30, 'x', true), categoryId: null }],
    });
    const divided = { ...payment, splits: [split('-20', 'mobile', true), split('-45', 'internet')] };
    const again = await mount(divided);
    expect(all(again, 'exceptional').map((x) => x.checked)).toEqual([true, false]);
    button(again, 'Make it whole again').click();
    await settle(again);
    toasts.at(-1).action.run();
    await settle(again);
    expect(api.post).toHaveBeenLastCalledWith('/transactions/t1/splits', { splits: [split(-20, 'mobile', true), split(-45, 'internet')] });
  });

  it('adds and takes away parts, with a note and a cost object when wanted', async () => {
    const el = await mount(payment, { costObjects: [{ id: 'c', name: 'Card', icon: '💳' }] });
    expect(all(el, 'note')).toHaveLength(0);
    button(el, 'Add a part').click();
    await settle(el);
    await type(el, 'amount', 1, '10');
    await type(el, 'amount', 2, '5');
    expect(all(el, 'amount').map((x) => x.value)).toEqual(['50', '10', '5']);
    (el.renderRoot.querySelectorAll('.icon')[1] as HTMLButtonElement).click();
    await settle(el);
    expect(all(el, 'amount').map((x) => x.value)).toEqual(['60', '5']);
    button(el, 'Notes, cost objects and exceptional parts').click();
    await settle(el);
    await type(el, 'note', 1, 'Tip');
    await type(el, 'cost-object', 1, 'c', 'change');
    button(el, 'Save').click();
    await settle(el);
    expect(api.post.mock.calls[0][1].splits[1]).toEqual({ amount: -5, categoryId: null, costObjectId: 'c', description: 'Tip', exceptional: false });
  });

  it('works by hand when the rules cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    divisionsApi.forPayment.mockRejectedValue(new Error('offline'));
    const el = await mount();
    expect(all(el, 'amount')).toHaveLength(2);
    vi.restoreAllMocks();
  });
});
