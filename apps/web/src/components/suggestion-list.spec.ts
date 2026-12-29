import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n/i18n';

const { api, divisionsApi, exceptionalApi, suggestionsApi } = vi.hoisted(() => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  divisionsApi: { forPayment: vi.fn(), payments: vi.fn(), divide: vi.fn(), undo: vi.fn() },
  exceptionalApi: { set: vi.fn() },
  suggestionsApi: { getAll: vi.fn(), accept: vi.fn(), dismiss: vi.fn(), undoCategories: vi.fn() },
}));
vi.mock('../api/client', () => ({ api, divisionsApi, exceptionalApi, suggestionsApi }));

const group = {
  key: 'categorise|bar|food',
  kind: 'categorise',
  payee: 'BAR PEPE',
  categoryId: 'food',
  because: { kind: 'payee', text: 'bar pepe', agree: 4, total: 4 },
  transactions: ['a', 'b'].map((id) => ({ id, date: '2026-12-01', amount: -9, description: `BAR ${id}` })),
};
const budget = {
  key: 'budget-new|food', kind: 'budget-new', categoryId: 'food', amount: 170, period: 'MONTHLY',
  current: null, typical: 163, count: 6, months: 6,
};
const merge = {
  key: 'category-merge|fun', kind: 'category-merge', basis: null, name: null, fromId: 'fun', intoId: 'food',
  transactionIds: [], amount: 0, share: null,
};
const split = {
  key: 'category-split|food', kind: 'category-split', basis: { kind: 'words', text: 'repsol' }, name: 'Repsol',
  fromId: 'food', intoId: 'food', transactionIds: ['a'], amount: 9, share: 0.5,
};
const waiting = (over: object = {}) => ({ savings: [], categorise: [], divide: [], rules: [], budgets: [], categories: [], investments: [], loans: [], assets: [], cash: [], names: [], exceptional: [], total: 0, ...over });

const toFood = (amount: number) => [
  { amount: amount * 0.8, categoryId: 'food', costObjectId: null, description: null },
  { amount: amount * 0.2, categoryId: 'fun', costObjectId: null, description: null },
];
const divide = (amounts: number[], over: object = {}) => ({
  key: 'rule-divide-now|r1', kind: 'divide', rule: { id: 'r1', name: 'Market' }, unusual: false, typical: -50,
  transactions: amounts.map((amount, i) => ({ id: `d${i}`, date: '2026-12-05', amount, description: 'MARKET 12', title: 'Market', splits: toFood(amount) })),
  ...over,
});

const settle = async (el: any) => {
  await new Promise((r) => setTimeout(r, 10));
  await el.updateComplete;
};
const text = (el: any) => el.renderRoot.textContent.replace(/\s+/g, ' ').trim();
const button = (el: any, label: string) =>
  [...el.renderRoot.querySelectorAll('button')].find((b: any) => b.textContent.trim() === label) as HTMLButtonElement;

describe('suggestion-list', () => {
  let toasts: any[];
  const onToast = (e: any) => toasts.push(e.detail);

  const mount = async (props: object = {}) => {
    await import('./suggestion-list');
    const el: any = Object.assign(document.createElement('suggestion-list'), props);
    document.body.append(el);
    await settle(el);
    return el;
  };

  beforeEach(() => {
    vi.resetAllMocks();
    i18n.setLocale('en');
    toasts = [];
    window.addEventListener('priperfin-notify', onToast);
    api.get.mockResolvedValue([{ id: 'food', name: 'Food', icon: '🍎' }, { id: 'fun', name: 'Fun' }]);
    suggestionsApi.accept.mockResolvedValue({ accepted: 1, categorised: [] });
  });
  afterEach(() => {
    window.removeEventListener('priperfin-notify', onToast);
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('divides new savings as suggested, or leads to Goals to change it', async () => {
    const division = {
      key: 'savings-division|80000', kind: 'savings-division', amount: 350, left: 0,
      shares: [
        { goalId: 't', name: 'Trip', targetAmount: 900, savedAmount: 600, due: '2027-06-01', amount: 300 },
        { goalId: 'c', name: 'Car', targetAmount: 900, savedAmount: 0, due: null, amount: 50 },
      ],
    };
    suggestionsApi.getAll.mockResolvedValue(waiting({ savings: [division], total: 1 }));
    const el = await mount();
    expect(text(el)).toMatch(/Divide .350\.00 of new savings between your goals/);
    expect(text(el)).toMatch(/300\.00 to Trip, .50\.00 to Car\. The nearest date comes first\./);
    expect(el.renderRoot.querySelector('a').getAttribute('href')).toBe('goals');
    button(el, 'Divide').click();
    await settle(el);
    expect(suggestionsApi.accept).toHaveBeenCalledWith([{ key: 'savings-division|80000' }]);
    button(el, 'Not now').click();
    await settle(el);
    expect(suggestionsApi.dismiss).toHaveBeenCalledWith('savings-division|80000');
    expect(toasts.at(-1).message).toContain('or in a month');
  });

  it('offers a goal for what is due, and asks whether its savings paid it', async () => {
    const paid = {
      key: 'goal-paid|g1|t1', kind: 'goal-paid', for: 'bill', goalId: 'g1', goal: 'Insurance', savedAmount: 650,
      payment: { id: 't1', day: '2026-12-18', amount: 620, description: 'INSURER LTD' },
    };
    const fresh = (kind: string, name: string) => ({
      key: `goal-new|${kind}|x`, kind: 'goal-new', for: { kind, id: 'x', name, amount: 7000, due: '2028-06-01' },
    });
    suggestionsApi.getAll.mockResolvedValue(waiting({ savings: [paid, fresh('loan', 'Car'), fresh('bill', 'Tax')], total: 3 }));
    const el = await mount();
    expect(text(el)).toMatch(/Insurance: .620\.00 was paid on Dec 18.*Did these savings pay it\?/);
    expect(text(el)).toMatch(/Save for the last payment of Car: .7,000\.00 It is due on Jun 1, 2028\./);
    expect(text(el)).toMatch(/Save for Tax: .7,000\.00/);

    button(el, 'No, other money').click();
    await settle(el);
    expect(suggestionsApi.accept).toHaveBeenLastCalledWith([{ key: 'goal-paid|g1|t1', fromSavings: false }]);
    button(el, 'Yes, these savings').click();
    await settle(el);
    expect(suggestionsApi.accept).toHaveBeenLastCalledWith([{ key: 'goal-paid|g1|t1', fromSavings: true }]);
    button(el, 'Add the goal').click();
    await settle(el);
    expect(suggestionsApi.accept).toHaveBeenLastCalledWith([{ key: 'goal-new|loan|x' }]);
    expect(toasts.at(-1).message).toBe('Added to your savings goals.');
  });

  it('offers a name for what is written in several ways, which can be changed first', async () => {
    const name = {
      key: 'payee-new|super sol', kind: 'payee-new', name: 'Super Sol', words: ['super sol'], ibans: [], payments: 12,
      shown: ['Super Sol Madrid', 'Super Sol Toledo'],
    };
    suggestionsApi.getAll.mockResolvedValue(waiting({ names: [name], total: 1 }));
    const el = await mount({ sections: ['names'] });
    expect(text(el)).toContain('“Super Sol Madrid” and “Super Sol Toledo”');
    const input = el.renderRoot.querySelector('input');
    expect(input.value).toBe('Super Sol');
    input.value = '  Sol ';
    input.dispatchEvent(new Event('input'));
    await settle(el);
    button(el, i18n.t('suggestions.names_do')).click();
    await settle(el);
    expect(suggestionsApi.accept).toHaveBeenCalledWith([{ key: 'payee-new|super sol', name: 'Sol' }]);
    expect(toasts.at(-1).message).toBe(i18n.t('suggestions.done_names'));
  });

  it('offers what looks like a payment into an investment, one by one or all', async () => {
    const payment = (id: string, amount: number) => ({
      key: `investment-payment:i:${id}`, kind: 'investment-payment', investmentId: 'i', investment: 'Fund',
      transaction: { id, date: '2026-12-08', amount, description: 'SUBSCRIPTION' },
    });
    suggestionsApi.getAll.mockResolvedValue(waiting({ investments: [payment('a', -500), payment('b', 20)] }));
    const el = await mount();
    expect(text(el)).toMatch(/Count .500\.00 as money put into Fund/);
    expect(text(el)).toMatch(/Count .20\.00 as money taken out of Fund/);
    button(el, 'No, thanks').click();
    await settle(el);
    expect(suggestionsApi.dismiss).toHaveBeenCalledWith('investment-payment:i:a');
    button(el, 'Accept all').click();
    await settle(el);
    expect(suggestionsApi.accept).toHaveBeenCalledWith([{ key: 'investment-payment:i:a' }, { key: 'investment-payment:i:b' }]);
    expect(toasts.at(-1).message).toBe('Added to the investment.');
  });

  it('offers the payments of a loan together, or only some of them', async () => {
    const loan = {
      key: 'loan-payments|l', kind: 'loan-payments', loanId: 'l', loan: 'Mortgage',
      transactions: ['a', 'b', 'c'].map((id) => ({ id, date: '2026-12-05', amount: -665.52, description: `LOAN ${id}` })),
    };
    suggestionsApi.getAll.mockResolvedValue(waiting({ loans: [loan], total: 1 }));
    const el = await mount();
    expect(text(el)).toContain('Add 3 payments to Mortgage');
    expect(text(el)).toContain('Only the interest then counts as spending');
    button(el, 'Accept').click();
    await settle(el);
    expect(suggestionsApi.accept).toHaveBeenLastCalledWith([{ key: loan.key }]);
    expect(toasts.at(-1).message).toBe('Added to the loan.');

    (el.renderRoot.querySelector('[aria-expanded="false"]') as HTMLButtonElement).click();
    await settle(el);
    const boxes = [...el.renderRoot.querySelectorAll('input[type="checkbox"]')] as HTMLInputElement[];
    expect(boxes).toHaveLength(3);
    boxes[2].checked = false;
    boxes[2].dispatchEvent(new Event('change'));
    await settle(el);
    ([...el.renderRoot.querySelectorAll('button')].find((b: any) => /^Accept/.test(b.textContent.trim())) as HTMLButtonElement).click();
    await settle(el);
    expect(suggestionsApi.accept).toHaveBeenLastCalledWith([{ key: loan.key, transactionIds: ['a', 'b'] }]);
  });

  it('says what probably belongs to a car, to accept or to choose', async () => {
    const costs = {
      key: 'asset-costs|car', kind: 'asset-costs', assetId: 'car', asset: 'Small car', assetKind: 'CAR', names: ['Petrol', 'Garage'],
    };
    suggestionsApi.getAll.mockResolvedValue(waiting({ assets: [costs], total: 1 }));
    const el = await mount();
    expect(text(el)).toContain('Petrol and Garage');
    expect(text(el)).toContain('Small car');
    expect(el.renderRoot.querySelector('a').getAttribute('href')).toBe('ownership?id=car&choose=1');
    button(el, 'Accept').click();
    await settle(el);
    expect(suggestionsApi.accept).toHaveBeenCalledWith([{ key: 'asset-costs|car' }]);
    button(el, 'No, thanks').click();
    await settle(el);
    expect(suggestionsApi.dismiss).toHaveBeenCalledWith('asset-costs|car');
  });

  it('leads to a wallet for who takes out cash', async () => {
    localStorage.setItem('priperfin_currency', 'EUR');
    const cash = { key: 'cash-wallet', kind: 'cash-wallet', withdrawals: 9, amount: 620, since: '2026-01-01' };
    suggestionsApi.getAll.mockResolvedValue(waiting({ cash: [cash], total: 1 }));
    const el = await mount();
    expect(text(el)).toContain('You took out €620.00 in cash, in 9 withdrawals');
    expect(text(el)).toContain('Since January 2026.');
    expect(el.renderRoot.querySelector('a').getAttribute('href')).toBe('cash?setup');
    button(el, 'No, thanks').click();
    await settle(el);
    expect(suggestionsApi.dismiss).toHaveBeenCalledWith('cash-wallet');
    localStorage.removeItem('priperfin_currency');
  });

  it('asks what an early repayment changed', async () => {
    localStorage.setItem('priperfin_currency', 'EUR');
    const key = 'loan-repayment|l|x';
    const repayment = {
      id: 'x', from: 'new', day: '2026-12-10', amount: 10000, description: 'AMORTIZACION', accountName: 'Main',
      sooner: { amount: 665.52, endsOn: '2040-10-05' }, lower: { amount: 598.8, endsOn: '2042-09-05' }, guess: 'LOWER',
    };
    suggestionsApi.getAll.mockResolvedValue(waiting({ loans: [{ key, kind: 'loan-repayment', loanId: 'l', loan: 'Mortgage', repayment }], total: 1 }));
    const el = await mount();
    expect(text(el)).toMatch(/Mortgage: €10,000\.00 on .* looks like an early repayment\. What did it change\?/);
    expect(text(el)).toContain('With a lower payment: €598.80 a month, until September 2042. Ending sooner: €665.52 a month, until October 2040. Your payments since then fit a lower payment.');
    button(el, 'The payment goes down').click();
    await settle(el);
    expect(suggestionsApi.accept).toHaveBeenLastCalledWith([{ key, repayment: 'LOWER' }]);
    button(el, 'It is not an early repayment').click();
    await settle(el);
    expect(suggestionsApi.dismiss).toHaveBeenCalledWith(key);
    localStorage.removeItem('priperfin_currency');
  });

  it('accepts a whole group, and can take it back', async () => {
    suggestionsApi.getAll.mockResolvedValue(waiting({ categorise: [group] }));
    const categorised = [{ categoryId: 'food', transactionIds: ['a', 'b'] }];
    suggestionsApi.accept.mockResolvedValue({ accepted: 1, categorised });
    const el = await mount();
    const changed = vi.fn();
    el.addEventListener('changed', changed);

    button(el, 'Accept').click();
    await settle(el);
    expect(suggestionsApi.accept).toHaveBeenCalledWith([{ key: group.key }]);
    expect(toasts[0].message).toBe('2 transactions now have a category.');
    toasts[0].action.run();
    await settle(el);
    expect(suggestionsApi.undoCategories).toHaveBeenCalledWith(categorised);
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it('divides payments as a rule says, some of them or all, and can take it back', async () => {
    suggestionsApi.getAll.mockResolvedValue(waiting({ divide: [divide([-50, -40])], total: 1 }));
    suggestionsApi.accept.mockResolvedValue({ accepted: 1, categorised: [], divided: ['d0'], rules: [] });
    const el = await mount();
    expect(text(el)).toMatch(/Divide 2 payments as the rule “Market” says The last one: .40\.00 Food · .10\.00 Fun/);
    el.renderRoot.querySelector('.toggle').click();
    await settle(el);
    expect(el.renderRoot.querySelectorAll('.how')).toHaveLength(2);
    el.renderRoot.querySelectorAll('input[type="checkbox"]')[1].dispatchEvent(new Event('change'));
    await settle(el);
    button(el, 'Accept 1').click();
    await settle(el);
    expect(suggestionsApi.accept).toHaveBeenCalledWith([{ key: 'rule-divide-now|r1', transactionIds: ['d0'] }]);
    expect(toasts.at(-1).message).toBe('1 payment divided.');
    toasts.at(-1).action.run();
    await settle(el);
    expect(divisionsApi.undo).toHaveBeenCalledWith(['d0']);
    expect(suggestionsApi.undoCategories).not.toHaveBeenCalled();
  });

  it('asks about a payment of an unusual size, and lets its parts be changed first', async () => {
    suggestionsApi.getAll.mockResolvedValue(waiting({ divide: [divide([-140], { unusual: true })], total: 1 }));
    divisionsApi.forPayment.mockResolvedValue({
      rule: { id: 'r1', name: 'Market', parts: [] }, splits: toFood(-140), words: null,
    });
    const el = await mount();
    expect(text(el)).toMatch(/Divide this .140\.00 by the rule “Market” too\?/);
    expect(text(el)).toMatch(/usually about .50\.00\. It would be .112\.00 Food · .28\.00 Fun\./);
    button(el, 'Leave whole').click();
    await settle(el);
    expect(suggestionsApi.dismiss).toHaveBeenCalledWith('rule-divide-now|r1');
    expect(toasts.at(-1).message).toBe('It stays whole.');

    button(el, 'Change the parts').click();
    await settle(el);
    await settle(el);
    const window_ = el.renderRoot.querySelector('split-transaction-modal');
    expect(window_.open).toBe(true);
    expect(divisionsApi.forPayment).toHaveBeenCalledWith('d0');
    const loads = suggestionsApi.getAll.mock.calls.length;
    window_.dispatchEvent(new CustomEvent('save', { detail: { transactionId: 'd0', ruleId: null } }));
    await settle(el);
    expect(window_.open).toBe(false);
    expect(suggestionsApi.getAll).toHaveBeenCalledTimes(loads + 1);
  });

  it('only offers to divide by hand what the rule does not fit', async () => {
    const short = divide([-5], { unusual: true });
    short.transactions[0].splits = null as any;
    suggestionsApi.getAll.mockResolvedValue(waiting({ divide: [short], total: 1 }));
    const el = await mount();
    expect(text(el)).toMatch(/The rule “Market” does not fit this .5\.00/);
    expect(button(el, 'Divide')).toBeUndefined();
    expect(button(el, 'Divide it myself')).toBeDefined();
  });

  it('makes a rule of what was divided alike each time, then shows the earlier payments', async () => {
    const rule = {
      key: 'rule-divide|market', kind: 'rule-divide', agree: 4, total: 4, rule: null, text: 'market', conditionsJson: '{}',
      parts: [
        { kind: 'PERCENT', value: 20, categoryId: 'fun', costObjectId: null, description: null },
        { kind: 'REST', value: null, categoryId: 'food', costObjectId: null, description: null },
      ],
    };
    suggestionsApi.getAll.mockResolvedValue(waiting({ rules: [rule], total: 1 }));
    suggestionsApi.accept.mockResolvedValue({ accepted: 1, categorised: [], divided: [], rules: ['new'] });
    divisionsApi.payments.mockResolvedValue({ rule: { id: 'new', name: 'market' }, transactions: divide([-50]).transactions.map((x) => ({ ...x, usual: true, left: false })) });
    const el = await mount({ sections: ['rules'], folded: true });
    el.renderRoot.querySelector('.bar').click();
    await settle(el);
    expect(text(el)).toContain('Always divide “market” like this');
    expect(text(el)).toContain('You did 4 of the last 4 times.');
    // It was the last one: the window must not go away with the list
    suggestionsApi.getAll.mockResolvedValue(waiting());
    button(el, i18n.t('suggestions.rule_create')).click();
    await settle(el);
    await settle(el);
    expect(divisionsApi.payments).toHaveBeenCalledWith('new');
    expect(el.hasAttribute('hidden')).toBe(false);
    el.renderRoot.querySelector('divide-earlier').dispatchEvent(new CustomEvent('close'));
    await settle(el);
    expect(el.hasAttribute('hidden')).toBe(true);
  });

  it('does not lose an undo pressed while the list is still loading', async () => {
    suggestionsApi.getAll.mockResolvedValue(waiting({ categorise: [group] }));
    suggestionsApi.accept.mockResolvedValue({ accepted: 1, categorised: [{ categoryId: 'food', transactionIds: ['a'] }] });
    const el = await mount();
    let loaded!: (v: unknown) => void;
    suggestionsApi.getAll.mockReturnValueOnce(new Promise((r) => { loaded = r; }));
    button(el, 'Accept').click();
    await settle(el);
    toasts[0].action.run();
    await settle(el);
    expect(suggestionsApi.undoCategories).not.toHaveBeenCalled();
    loaded(waiting());
    await settle(el);
    expect(suggestionsApi.undoCategories).toHaveBeenCalledTimes(1);
  });

  it('accepts only the transactions left ticked', async () => {
    suggestionsApi.getAll.mockResolvedValue(waiting({ categorise: [group] }));
    const el = await mount();
    el.renderRoot.querySelector('.toggle').click();
    await el.updateComplete;
    el.renderRoot.querySelector('input[type=checkbox]').dispatchEvent(new Event('change'));
    await el.updateComplete;
    button(el, 'Accept 1').click();
    await settle(el);
    expect(suggestionsApi.accept).toHaveBeenCalledWith([{ key: group.key, transactionIds: ['b'] }]);
  });

  it('lets the user say which month a budget starts in, or turn it down', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-27T12:00:00Z'), toFake: ['Date'] });
    suggestionsApi.getAll.mockResolvedValue(waiting({ budgets: [budget] }));
    const el = await mount();
    button(el, 'From January').click();
    await settle(el);
    expect(suggestionsApi.accept).toHaveBeenCalledWith([{ key: budget.key, from: 'next' }]);
    button(el, 'No, thanks').click();
    await settle(el);
    expect(suggestionsApi.dismiss).toHaveBeenLastCalledWith(budget.key);
    toasts.at(-1).action.run();
    await settle(el);
    expect(suggestionsApi.dismiss).toHaveBeenLastCalledWith(budget.key, true);
    vi.useRealTimers();
  });

  it('merges only after asking, because that cannot be undone', async () => {
    suggestionsApi.getAll.mockResolvedValue(waiting({ categories: [merge] }));
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const el = await mount();
    button(el, 'Merge').click();
    await settle(el);
    expect(ask).toHaveBeenCalledWith('Merge Fun into Food? This cannot be undone.');
    expect(suggestionsApi.accept).not.toHaveBeenCalled();
    ask.mockReturnValue(true);
    button(el, 'Merge').click();
    await settle(el);
    expect(suggestionsApi.accept).toHaveBeenCalledWith([{ key: merge.key }]);
  });

  it('creates a category under the name typed, never without one', async () => {
    suggestionsApi.getAll.mockResolvedValue(waiting({ categories: [split] }));
    const el = await mount();
    const input = el.renderRoot.querySelector('.name-input');
    expect(input.value).toBe('Repsol');
    input.value = ' ';
    input.dispatchEvent(new Event('input'));
    await el.updateComplete;
    expect(button(el, 'Create it').disabled).toBe(true);
    input.value = 'Fuel ';
    input.dispatchEvent(new Event('input'));
    await el.updateComplete;
    button(el, 'Create it').click();
    await settle(el);
    expect(suggestionsApi.accept).toHaveBeenCalledWith([{ key: split.key, name: 'Fuel' }]);
  });

  it('asks whether a large payment was an exception, and can take the mark back', async () => {
    const sofa = {
      key: 'exceptional|t', kind: 'exceptional', monthly: 75, usual: 1200.4, unsure: true,
      transaction: { id: 't', date: '2026-12-01', amount: -900, description: 'SOFAS SL 0231', title: 'Sofas' },
    };
    suggestionsApi.getAll.mockResolvedValue(waiting({ exceptional: [sofa], total: 1 }));
    suggestionsApi.accept.mockResolvedValue({ accepted: 1, categorised: [], divided: [], rules: [], exceptional: ['t'] });
    const el = await mount();
    expect(text(el)).toContain('Exceptional payments');
    expect(text(el)).toContain('Mark $900.00 as exceptional?');
    expect(text(el)).toMatch(/“Sofas”, .*You usually spend about \$1,200 a month, and this alone adds \$75 to the average of a year\. If it comes back every year, say no\./);
    button(el, 'Mark it').click();
    await settle(el);
    expect(suggestionsApi.accept).toHaveBeenCalledWith([{ key: sofa.key }]);
    expect(toasts[0].message).toBe('Averages and forecasts now leave it out.');
    toasts[0].action.run();
    await settle(el);
    expect(exceptionalApi.set).toHaveBeenCalledWith('t', false);
    button(el, 'No, thanks').click();
    await settle(el);
    expect(suggestionsApi.dismiss).toHaveBeenCalledWith(sofa.key);
  });

  it('shows what is left after an answer that came too late', async () => {
    suggestionsApi.getAll.mockResolvedValueOnce(waiting({ categorise: [group] })).mockResolvedValue(waiting());
    suggestionsApi.accept.mockRejectedValue(new Error('This suggestion no longer applies'));
    const el = await mount();
    button(el, 'Accept').click();
    await settle(el);
    expect(toasts[0].message).toContain('This suggestion no longer applies');
    expect(text(el)).toContain('Nothing to suggest right now');
  });

  it('is one line on another screen, and not there at all when empty', async () => {
    suggestionsApi.getAll.mockResolvedValueOnce(waiting({ budgets: [budget], categorise: [group] })).mockResolvedValue(waiting());
    const el = await mount({ folded: true, sections: ['budgets', 'categories'] });
    expect(text(el)).toContain('1 suggestion');
    expect(text(el)).not.toContain('Set a budget');
    el.renderRoot.querySelector('.bar').click();
    await el.updateComplete;
    expect(text(el)).toContain('Set a budget for Food');
    await el.load();
    await el.updateComplete;
    expect(el.hidden).toBe(true);
    expect(text(el)).toBe('');
  });
});
