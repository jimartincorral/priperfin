import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n/i18n';

const { loansApi, assetsApi, savingsApi } = vi.hoisted(() => ({
  loansApi: {
    getAll: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), setChange: vi.fn(), removeChange: vi.fn(),
    searchPayments: vi.fn(), addPayments: vi.fn(), dismissPayments: vi.fn(), removePayment: vi.fn(), answerRepayment: vi.fn(),
  },
  assetsApi: { getAll: vi.fn() },
  savingsApi: { get: vi.fn() },
}));
vi.mock('../api/client', () => ({ loansApi, assetsApi, savingsApi }));

const pay = (id: string, extra = {}) => ({
  id, day: '2026-12-05', amount: 665.52, description: `LOAN ${id}`, accountName: 'Main', kind: 'payment', interest: 251.04, principal: 414.48, ...extra,
});
const loan = (extra = {}) => ({
  id: 'l', name: 'Mortgage', assetId: 'home', amount: 120000, firstPayment: '2024-02-05', months: 240, firstRate: 3, finalPayment: null,
  reviewMonths: null, firstReview: null, followPayments: false, startsOn: '2024-01-05',
  owed: 100000, rate: 3, next: { due: '2027-01-05', amount: 665.52, interest: 250, principal: 415.52 },
  paymentsLeft: 189, lastAmount: 664.1, endsOn: '2042-09-05', interestPaid: 9000, interestLeft: 25000, repaid: 20000, nextReview: null,
  changes: [{ id: 'c1', day: '2025-06-01', kind: 'EXTRA', amount: 5000, shorter: true }],
  years: [2025, 2026, 2027].map((year, i) => ({ year, owed: 110000 - i * 5000, interest: 3300, principal: 4700, extra: 0 })),
  payments: [pay('p1')], likely: [], questions: [], ...extra,
});
const question = (extra = {}) => ({
  id: 'x', from: 'new', day: '2026-12-10', amount: 10000, description: 'AMORTIZACION', accountName: 'Main',
  sooner: { amount: 665.52, endsOn: '2040-10-05' }, lower: { amount: 598.8, endsOn: '2042-09-05' }, guess: null, ...extra,
});
const home = { id: 'home', name: 'Flat', kind: 'HOME', worth: 150000, yearlyChange: null, values: [{ day: '2024-01-05', value: 150000 }], valuedOn: '2024-01-05' };

const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
let el: any;
const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r));
  await el.updateComplete;
};
async function mount(query = '') {
  (window.location as any).search = query;
  await import('./view-loans');
  el = document.createElement('view-loans');
  document.body.append(el);
  await settle();
  return el.shadowRoot as ShadowRoot;
}
const inside = (tag: string, from: ShadowRoot = el.shadowRoot) => from.querySelector(tag)!.shadowRoot as ShadowRoot;
const details = () => inside('loan-details');
const press = async (root: ShadowRoot, label: string) => {
  const button = [...root.querySelectorAll('button')].find((b) => text(b).includes(label) || b.title === label);
  if (!button) throw new Error(`No button "${label}"`);
  button.click();
  await settle();
};
const type = async (root: ShadowRoot, name: string, value: string) => {
  const input = root.querySelector(`[name="${name}"]`) as HTMLInputElement;
  input.value = value;
  input.dispatchEvent(new Event(input.type === 'date' || input.tagName === 'SELECT' ? 'change' : 'input'));
  await settle();
};
const submit = async (root: ShadowRoot) => {
  root.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  await settle();
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T12:00:00') });
  i18n.setLocale('en');
  localStorage.setItem('priperfin_currency', 'EUR');
  loansApi.getAll.mockResolvedValue([loan()]);
  assetsApi.getAll.mockResolvedValue([home]);
  savingsApi.get.mockResolvedValue({ total: 30000 });
});
afterEach(() => {
  el?.remove();
  vi.useRealTimers();
  vi.resetAllMocks();
  vi.restoreAllMocks();
  localStorage.removeItem('priperfin_currency');
  (window.location as any).search = '';
});

describe('a loan', () => {
  it('says how it stands, and what is theirs of the home', async () => {
    await mount();
    const panel = details().querySelector('.d-panel');
    expect(text(panel)).toContain('€100,000.00 still to pay');
    expect(text(panel)).toMatch(/The next payment, on .*5.*, is €665\.52: €250\.00 of interest and €415\.52 off the debt\./);
    expect(text(panel)).toContain('Flat is worth €150,000.00. €50,000.00 of it is yours, 33%.');
    expect([...panel!.querySelectorAll('dl > div')].map(text)).toEqual([
      'Ends inSeptember 2042', 'Time left15 years and 9 months', 'Interest still to pay€25,000.00',
      'Interest paid so far€9,000.00', 'Paid off so far€20,000.00', 'Fixed rate3%',
    ]);
  });

  it('says what the larger last payment is', async () => {
    loansApi.getAll.mockResolvedValue([loan({ finalPayment: 8500, lastAmount: 8499.98 })]);
    await mount();
    expect(text(details().querySelector('dl'))).toContain('Last payment€8,499.98');
  });

  it('shows what is left to say of one that is paid off', async () => {
    loansApi.getAll.mockResolvedValue([loan({ owed: 0, next: null, paymentsLeft: 0, endsOn: null, interestLeft: 0 })]);
    await mount();
    expect(text(details().querySelector('.headline'))).toBe('€0.00 Paid off');
    expect(details().querySelector('early-repayment')).toBeNull();
  });

  it('opens the one in the address, and changes between them', async () => {
    loansApi.getAll.mockResolvedValue([loan(), loan({ id: 'car', name: 'Car', assetId: null })]);
    const root = await mount('?loan=car');
    expect(text(details().querySelector('h2'))).toBe('Car');
    await press(root, 'Mortgage');
    expect(text(details().querySelector('h2'))).toBe('Mortgage');
  });

  it('says why it could not load', async () => {
    loansApi.getAll.mockRejectedValue(new Error('no connection'));
    expect(text((await mount()).querySelector('.error'))).toBe('Could not load the loans: no connection');
  });

  it('is only deleted after asking', async () => {
    await mount();
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await press(details(), 'Delete');
    expect(loansApi.remove).not.toHaveBeenCalled();
    ask.mockReturnValue(true);
    loansApi.remove.mockResolvedValue(undefined);
    await press(details(), 'Delete');
    expect(loansApi.remove).toHaveBeenCalledWith('l');
  });
});

describe('its payments', () => {
  it('say how much was interest', async () => {
    loansApi.getAll.mockResolvedValue([loan({ payments: [pay('p1'), pay('p2', { kind: 'extra', amount: 5000 }), pay('p3', { kind: 'unknown' })] })]);
    await mount();
    expect([...details().querySelectorAll('.paid')].map(text)).toEqual([
      '€665.52€251.04 interest', '€5,000.00early repayment', '€665.52no payment was due, so it is spending',
    ]);
  });

  it('adds the likely ones, or stops asking', async () => {
    loansApi.getAll.mockResolvedValue([loan({ likely: [pay('n1')] })]);
    await mount();
    expect(text(details())).toContain('1 payment looks like this loan’s.');
    loansApi.dismissPayments.mockResolvedValue(undefined);
    await press(details(), 'Not this loan');
    expect(loansApi.dismissPayments).toHaveBeenCalledWith('l', ['n1']);
    expect(loansApi.getAll).toHaveBeenCalledTimes(2);
  });

  it('are followed without touching the terms, the first rate included', async () => {
    loansApi.getAll.mockResolvedValue([loan({ rate: 4, firstRate: 3, reviewMonths: 12, firstReview: '2025-02-05', nextReview: '2027-02-05' })]);
    await mount();
    loansApi.update.mockResolvedValue(undefined);
    const box = details().querySelector('.check input[type="checkbox"]') as HTMLInputElement;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    await settle();
    expect(loansApi.update).toHaveBeenCalledWith('l', {
      name: 'Mortgage', assetId: 'home', amount: 120000, firstPayment: '2024-02-05', months: 240, rate: 3, finalPayment: null,
      reviewMonths: 12, firstReview: '2025-02-05', followPayments: true,
    });
  });
});

describe('what changed at the bank', () => {
  it('takes the new rate from the day of the review', async () => {
    loansApi.getAll.mockResolvedValue([loan({ reviewMonths: 12, firstReview: '2026-01-05', nextReview: '2027-01-05' })]);
    await mount();
    expect(text(details().querySelector('.notice'))).toContain('The rate of Mortgage is reviewed on');
    await press(details(), 'New rate');
    expect((details().querySelector('input[name="day"]') as HTMLInputElement).value).toBe('2027-01-05');
    await type(details(), 'figure', '2.75');
    loansApi.setChange.mockResolvedValue(undefined);
    await submit(details());
    expect(loansApi.setChange).toHaveBeenCalledWith('l', { kind: 'RATE', day: '2027-01-05', rate: 2.75 });
    expect(details().querySelector('form')).toBeNull();
  });

  it('keeps what was typed when the server refuses it', async () => {
    await mount();
    await press(details(), 'Early repayment');
    await type(details(), 'figure', '5000');
    // Neither is chosen for them
    const save = [...details().querySelectorAll('form button')].find((b) => text(b) === 'Save') as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    await submit(details());
    expect(loansApi.setChange).not.toHaveBeenCalled();
    details().querySelector('form input[type="radio"]')!.dispatchEvent(new Event('change'));
    await settle();
    expect(save.disabled).toBe(false);
    loansApi.setChange.mockRejectedValue(new Error('That day has not come yet'));
    await submit(details());
    expect(text(details().querySelector('.error'))).toBe('Could not save: That day has not come yet');
    expect((details().querySelector('input[name="figure"]') as HTMLInputElement).value).toBe('5000');
    expect(loansApi.setChange).toHaveBeenCalledWith('l', { kind: 'EXTRA', day: '2026-12-28', amount: 5000, shorter: false });
  });

  it('takes a change back', async () => {
    await mount();
    loansApi.removeChange.mockResolvedValue(undefined);
    expect(text(details())).toContain('€5,000.00 repaid early, to end sooner');
    await press(details(), 'Delete this change');
    expect(loansApi.removeChange).toHaveBeenCalledWith('l', 'c1');
  });
});

describe('an early repayment', () => {
  it('asks what it changed, with what each way comes to', async () => {
    loansApi.getAll.mockResolvedValue([loan({ questions: [question()] })]);
    await mount();
    const panel = details().querySelector('.questions')!;
    expect(text(panel)).toMatch(/^Did you repay early\? €10,000\.00 on .*10.* looks like an early repayment\. What did it change\? AMORTIZACION · Main/);
    expect([...panel.querySelectorAll('.answer')].map(text)).toEqual([
      'The payment goes down €598.80 a month, until September 2042', 'The loan ends sooner €665.52 a month, until October 2040',
    ]);
    loansApi.answerRepayment.mockResolvedValue(undefined);
    await press(details(), 'The payment goes down');
    expect(loansApi.answerRepayment).toHaveBeenLastCalledWith('l', 'x', 'LOWER');
    await press(details(), 'The loan ends sooner');
    expect(loansApi.answerRepayment).toHaveBeenLastCalledWith('l', 'x', 'SOONER');
    await press(details(), 'It is not an early repayment');
    expect(loansApi.answerRepayment).toHaveBeenLastCalledWith('l', 'x', 'NO');
    expect(loansApi.getAll).toHaveBeenCalledTimes(4);
  });

  it('says which one fits the payments since', async () => {
    loansApi.getAll.mockResolvedValue([loan({ questions: [
      question({ from: 'linked', guess: 'SOONER' }),
      question({ id: 'c1', from: 'typed', guess: 'LOWER', description: null }),
    ] })]);
    await mount();
    const [linked, typed] = [...details().querySelectorAll('.question')];
    expect([...linked.querySelectorAll('.fits')].map((e) => text(e.parentElement!))).toEqual([expect.stringContaining('The loan ends sooner')]);
    expect(text(typed)).toMatch(/You said the €10,000\.00 you repaid on .* ends the loan sooner, but your payments have gone down since\./);
    expect(text(typed)).toContain('Leave it as it is');
  });

  it('is listed with what it changed, and that can be switched', async () => {
    loansApi.getAll.mockResolvedValue([loan({ payments: [
      pay('p1'), pay('x', { kind: 'extra', amount: -8000, answer: 'LOWER' }), pay('y', { kind: 'extra', amount: -900, answer: null }),
    ] })]);
    await mount();
    const rows = [...details().querySelectorAll('li')].filter((li) => li.querySelector('.switch'));
    expect(rows.map(text)).toEqual([
      expect.stringMatching(/^€8,000\.00 repaid early, to pay less a month .* End it sooner instead$/),
      expect.stringMatching(/^€5,000\.00 repaid early, to end sooner .* Lower the payment instead/),
    ]);
    // One that is a payment is taken out among the payments
    expect(rows.map((r) => !!r.querySelector('.d-icon-btn'))).toEqual([false, true]);
    loansApi.answerRepayment.mockResolvedValue(undefined);
    await press(details(), 'End it sooner instead');
    expect(loansApi.answerRepayment).toHaveBeenLastCalledWith('l', 'x', 'SOONER');
    await press(details(), 'Lower the payment instead');
    expect(loansApi.answerRepayment).toHaveBeenLastCalledWith('l', 'c1', 'LOWER');
  });
});

describe('repaying early', () => {
  const early = () => inside('early-repayment', details());

  it('compares both ways', async () => {
    await mount();
    expect(early().querySelector('.ways')).toBeNull();
    await type(early(), 'amount', '10000');
    const [shorter, lower] = [...early().querySelectorAll('.way')].map(text);
    expect(shorter).toMatch(/^Same payment, sooner done 1 year and 11 months sooner/);
    expect(shorter).toMatch(/You save €[\d,.]+\./);
    expect(lower).toMatch(/^Same end, lower payment €59\d\.\d\d a month Instead of €665\.52, until September 2042\./);
    expect((early().querySelector('time-chart') as any).comparison.label).toBe('Sooner done');
  });

  it('says so when a fixed sum is less than the payment', async () => {
    await mount();
    await press(early(), 'Fixed sum');
    await type(early(), 'amount', '600');
    expect(text(early())).toContain('Your payment is already €665.52. Type in more than that.');
    await type(early(), 'amount', '900');
    expect(early().querySelectorAll('.way')).toHaveLength(1);
    expect(text(early())).toContain('You pay €900.00 each month and finish in');
  });
});

describe('adding a loan', () => {
  const editor = () => inside('loan-editor');

  it('takes it for the home only while no other loan paid for that', async () => {
    const chosen = () => editor().querySelector<HTMLSelectElement>('[name="asset"]')!.selectedOptions[0].value;
    await mount('?add=1');
    expect(chosen()).toBe('');
    el.remove();
    loansApi.getAll.mockResolvedValue([]);
    await mount('?add=1');
    expect(chosen()).toBe('home');
  });

  it('shows what the terms come to before it saves them', async () => {
    loansApi.getAll.mockResolvedValue([]);
    await mount('?add=1');
    await type(editor(), 'name', ' Mortgage ');
    await type(editor(), 'amount', '120000');
    await type(editor(), 'firstPayment', '2024-02-05');
    await type(editor(), 'term', '20');
    await type(editor(), 'rate', '3');
    expect(text(editor().querySelector('[role="status"]'))).toBe('That is €665.52 a month at 3% for 20 years, until January 2044.');
    loansApi.create.mockResolvedValue({ id: 'new' });
    await submit(editor());
    expect(loansApi.create).toHaveBeenCalledWith({
      name: 'Mortgage', assetId: 'home', amount: 120000, firstPayment: '2024-02-05', months: 240, rate: 3, finalPayment: null,
      reviewMonths: null, firstReview: null, followPayments: false,
    });
    expect(editor().querySelector('form')).toBeNull();
  });

  it('takes a larger last payment', async () => {
    await mount('?add=1');
    for (const [name, value] of [['name', 'Car'], ['amount', '20000'], ['firstPayment', '2026-01-05'], ['unit', 'months'], ['term', '49'], ['rate', '6']]) {
      await type(editor(), name, value);
    }
    expect(editor().querySelector('[name="final"]')).toBeNull();
    const box = editor().querySelector('[name="hasFinal"]') as HTMLInputElement;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    await settle();
    await type(editor(), 'final', '8500');
    expect(text(editor().querySelector('[role="status"]'))).toBe(
      'That is €313.36 a month at 6% for 4 years, and a last payment of €8,500.00 in January 2030.',
    );
    loansApi.create.mockResolvedValue({ id: 'new' });
    await submit(editor());
    expect(loansApi.create).toHaveBeenCalledWith(expect.objectContaining({ months: 49, finalPayment: 8500 }));
  });

  it('asks when a variable rate is reviewed', async () => {
    await mount('?add=1');
    expect(editor().querySelector('[name="firstReview"]')).toBeNull();
    await type(editor(), 'kind', 'variable');
    expect(editor().querySelector('[name="firstReview"]')).not.toBeNull();
    expect((editor().querySelector('[name="reviewMonths"]') as HTMLInputElement).value).toBe('12');
  });

  it('starts from an empty screen that says what it is for', async () => {
    loansApi.getAll.mockResolvedValue([]);
    const root = await mount();
    expect(text(root.querySelector('.empty'))).toContain('No loans yet');
    await press(root, 'Add a loan');
    expect(editor().querySelector('form')).not.toBeNull();
  });
});

describe('buying a home', () => {
  const buy = () => inside('home-purchase');

  it('adds up what has to be saved, and compares it with the savings', async () => {
    await mount('?tab=buy');
    expect(text(buy())).toContain('Type in a price to see what you need.');
    await type(buy(), 'price', '200000');
    await type(buy(), 'tax', '10');
    for (const cost of ['notary', 'registry', 'agency', 'valuation']) await type(buy(), cost, '500');
    expect(text(buy().querySelector('.headline'))).toBe('€62,000.00');
    expect([...buy().querySelectorAll('section:last-child li')].map(text)).toEqual([
      'Deposit, 20%€40,000.00', 'Tax, 10%€20,000.00', 'Other costs€2,000.00',
    ]);
    expect(text(buy())).toContain('You have €30,000.00 in savings, so €32,000.00 is missing.');
  });

  it('suggests the tax of the region, and lets it be changed', async () => {
    await mount('?tab=buy');
    const tax = () => (buy().querySelector('[name="tax"]') as HTMLInputElement).value;
    expect(tax()).toBe('');
    await type(buy(), 'region', (buy().querySelectorAll('[name="region"] option')[1] as HTMLOptionElement).value);
    expect(Number(tax())).toBeGreaterThan(0);
    await type(buy(), 'tax', '4');
    expect(tax()).toBe('4');
  });

  it('shows the payment once there is a rate', async () => {
    await mount('?tab=buy');
    await type(buy(), 'price', '150000');
    expect(text(buy())).toContain('Type in the interest and the years to see the payment.');
    await type(buy(), 'rate', '3');
    await type(buy(), 'years', '20');
    expect(text(buy())).toContain('€665.52 a month');
  });
});
