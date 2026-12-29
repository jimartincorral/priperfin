import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n/i18n';

const { assetCostsApi, assetsApi, goalsApi, loansApi } = vi.hoisted(() => ({
  assetCostsApi: { get: vi.fn(), getComparison: vi.fn(), setComparison: vi.fn() },
  assetsApi: { getAll: vi.fn() },
  goalsApi: { list: vi.fn(), create: vi.fn() },
  loansApi: { getAll: vi.fn() },
}));
vi.mock('../api/client', () => ({ assetCostsApi, assetsApi, goalsApi, loansApi }));

const part = (kind: string, id: string, name: string, amount: number) => ({ kind, id, name, icon: null, amount, payments: [] });
const cost = (extra = {}) => ({
  id: 'car', name: 'Small car', kind: 'CAR', since: '2024-12-28', soldOn: null, chosen: true, changes: true, years: [], readings: [], asks: [],
  km: { perYear: 12000, each: 0.4, fuel: 0.1 }, likely: { categoryIds: [], recurringIds: [], fuelIds: [] },
  year: {
    from: '2025-12-01', to: '2026-11-30', months: 12, total: 0, perMonth: 0, lost: 0, gained: 0, paidPerMonth: 0,
    parts: [part('category', 'petrol', 'Petrol', 1200), part('bill', 'policy', 'Car insurance', 500)],
  },
  ...extra,
});
const costs = (extra = {}) => ({ assets: [cost(extra)], categories: [{ id: 'petrol', isFuel: true }], bills: [], loans: [] });
/** Its last payment of 6,000 is on 5 June 2028. */
const loan = {
  id: 'l', assetId: 'car', owed: 9000, rate: 6, paymentsLeft: 18, finalPayment: 6000, endsOn: '2028-06-05',
  next: { due: '2027-01-05', amount: 218.5, interest: 45, principal: 173.5 },
};
const offer = (extra = {}) => ({
  name: 'Blue one', price: 20000, age: 0, fees: 0, borrowed: 0, rate: 0, months: 0, final: null,
  energy: 'PETROL', uses: 5, unitPrice: null, loses: null, parts: [], ...extra,
});
const choice = (extra = {}) => ({
  when: 'now', years: 5, kmPerYear: null, sellFor: null, handBack: false, earlyFee: 0, repairs: 0, loses: null, cars: [offer()], ...extra,
});

const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
let el: any;
let toasts: any[];
const onToast = (e: any) => toasts.push(e.detail);
const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r));
  await el.updateComplete;
};
async function mount(query = '?id=car') {
  (window.location as any).search = query;
  await import('./view-car-choice');
  el = document.createElement('view-car-choice');
  document.body.append(el);
  await settle();
  return el.shadowRoot as ShadowRoot;
}
const dialog = () => el.shadowRoot.querySelector('car-offer-editor')!.shadowRoot as ShadowRoot;
const find = (root: ShadowRoot, label: string) =>
  [...root.querySelectorAll('button')].find((b) => text(b).includes(label) || b.getAttribute('aria-label')?.includes(label));
const press = async (root: ShadowRoot, label: string) => {
  const button = find(root, label);
  if (!button) throw new Error(`No button "${label}"`);
  button.click();
  await settle();
};
const enter = async (root: ShadowRoot, field: string, value: string) => {
  const input = root.querySelector(field.includes('=') ? field : `[name="${field}"]`) as HTMLInputElement;
  input.value = value;
  input.dispatchEvent(new Event('input'));
  input.dispatchEvent(new Event('change'));
  await settle();
};
const pick = async (root: ShadowRoot, name: string, value: string) => {
  const select = root.querySelector(`select[name="${name}"]`) as HTMLSelectElement;
  select.value = value;
  select.dispatchEvent(new Event('change'));
  await settle();
};
const saved = () => assetCostsApi.setComparison.mock.lastCall!;
const plans = (root: ShadowRoot) => [...root.querySelectorAll('.plan')].map((p) => text(p));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T12:00:00') });
  i18n.setLocale('en');
  localStorage.setItem('priperfin_currency', 'EUR');
  toasts = [];
  window.addEventListener('priperfin-notify', onToast);
  assetCostsApi.get.mockResolvedValue(costs());
  assetCostsApi.getComparison.mockResolvedValue(choice());
  assetCostsApi.setComparison.mockResolvedValue(undefined);
  assetsApi.getAll.mockResolvedValue([
    { id: 'flat', name: 'Flat', kind: 'HOME', worth: 1, yearlyChange: null, values: [] },
    { id: 'car', name: 'Small car', kind: 'CAR', worth: 10000, yearlyChange: -15, values: [] },
  ]);
  goalsApi.list.mockResolvedValue([]);
  goalsApi.create.mockResolvedValue({});
  loansApi.getAll.mockResolvedValue([loan]);
});
afterEach(() => {
  el?.remove();
  window.removeEventListener('priperfin-notify', onToast);
  (window.location as any).search = '';
  vi.useRealTimers();
  vi.resetAllMocks();
  vi.restoreAllMocks();
  localStorage.removeItem('priperfin_currency');
});

describe('keeping the car or replacing it', () => {
  it('starts with a car to add', async () => {
    assetCostsApi.getComparison.mockResolvedValue(null);
    const root = await mount();
    expect(text(root)).toContain('Add a car you are thinking about. PriPerFin puts what it would cost next to what Small car really costs you');
    expect(plans(root)).toHaveLength(1);
    expect(root.querySelector('[name="when"]')).toBeNull();

    await press(root, 'Add a car');
    const form = dialog();
    for (const [name, value] of [['name', ' Red one '], ['price', '15000'], ['age', '3'], ['uses', '6']]) await enter(form, name, value);
    // Three years old, it loses less than a new one
    expect(text(form)).toMatch(/About 1\d(\.\d)? % a year over these years, from the table by age/);
    expect(text(form)).toContain('That is €1,044 a year.');
    await enter(form, 'borrowed', '5000');
    await enter(form, 'rate', '6');
    await enter(form, 'months', '48');
    await enter(form, '[data-key="bill|policy"]', '620');
    await enter(form, '[data-key="other|"]', '80');
    expect(text(form)).toContain('Together €700 a year. Yours: €500.');
    form.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();

    expect(saved()).toEqual(['car', choice({
      cars: [{
        name: 'Red one', price: 15000, age: 3, fees: 0, borrowed: 5000, rate: 6, months: 48, final: null,
        energy: 'PETROL', uses: 6, unitPrice: null, loses: null,
        parts: [{ key: 'bill|policy', name: 'Car insurance', amount: 620 }, { key: 'other|', name: '', amount: 80 }],
      }],
    })]);
    expect(plans(root)[1]).toMatch(/^Red one €\d+ a month/);
    expect(dialog().querySelector('form')).toBeNull();
  });

  it('puts them next to each other and says which costs least', async () => {
    const root = await mount();
    const [keep, other] = plans(root);
    expect(keep).toMatch(/^Keep Small car €\d+ a month Fuel or charging€100 Insurance, garage and the rest€42/);
    expect(keep).toContain('With its loan, until June 2028. The last payment is €6,000.');
    expect(other).toMatch(/^Blue one €\d+ a month €\d+ a month more than keeping yours/);
    // 20,000 less the 10,000 it brings, plus the 9,000 still owed
    expect(other).toContain('You need on the day€19,000');
    expect(other).toMatch(/If you replace it Now€\d+ a month more than keeping yours€\d+ At the last payment, June 2028/);
    expect(text(root.querySelector('.said'))).toMatch(/^Keeping yours costs least: €\d+ a month\. Blue one is next.*from today until December 2031\./);
  });

  it('asks what they get for it, or hands it back at the last payment', async () => {
    const root = await mount();
    expect(text(root)).toContain('It should be worth about €10,000 now.');
    expect(text(root)).toContain('You still owe €9,000.');
    await enter(root, 'sellFor', '9000');
    await enter(root, 'earlyFee', '1');
    expect(saved()[1]).toMatchObject({ sellFor: 9000, earlyFee: 1 });
    expect(plans(root)[1]).toContain('You need on the day€20,090');

    // What they get for it was for another month
    await pick(root, 'when', 'last');
    expect(saved()[1]).toMatchObject({ when: 'last', sellFor: null, handBack: false });
    expect(root.querySelector('[name="earlyFee"]')).toBeNull();
    await press(root, 'I hand it back');
    expect(saved()[1]).toMatchObject({ handBack: true });
    expect(text(root)).toMatch(/It should be worth about €[\d,]+ by then, €[\d,]+ more than you would still owe\. Handing it back gives that away\./);
    expect(plans(root)[1]).toContain('You need on the day€20,000');
    await pick(root, 'when', '2027-10');
    expect(saved()[1]).toMatchObject({ when: '2027-10', handBack: false });
    expect(text(root.querySelector('.said'))).toContain('yours until October 2027, then the other one for 5 years');
  });

  it('makes a goal of what they need on the day', async () => {
    const root = await mount();
    // Not for today
    expect(find(root, 'Save for it')).toBeUndefined();
    expect(text(root)).toContain('Choose a later month above to save for it.');
    await pick(root, 'when', '2027-10');
    await press(root, 'Save for it');
    const goal = goalsApi.create.mock.lastCall![0];
    expect(goal).toEqual({ name: 'Blue one', targetAmount: expect.any(Number), targetDate: '2027-10-01' });
    expect(goal.targetAmount % 1).toBe(0);
    expect(toasts[0].message).toMatch(/^Blue one is now a goal: €[\d,]+ by Oct 1, 2027$/);
    expect(find(root, 'Save for it')).toBeUndefined();
    expect(text(root)).toContain('Is one of your goals');
  });

  it('says when the goal could not be added', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    goalsApi.create.mockRejectedValue(new Error('no'));
    assetCostsApi.getComparison.mockResolvedValue(choice({ when: '2027-10' }));
    const root = await mount();
    await press(root, 'Save for it');
    expect(text(root.querySelector('[role="alert"]'))).toBe('Could not add the goal: no');
    expect(find(root, 'Save for it')!.disabled).toBe(false);
  });

  it('changes a car, and removes it with a way back', async () => {
    assetCostsApi.getComparison.mockResolvedValue(choice({ cars: [offer(), offer({ name: 'Second' }), offer({ name: 'Third' })] }));
    const root = await mount();
    expect(find(root, 'Add a car')!.disabled).toBe(true);
    expect(text(root)).toContain('You can compare three cars.');
    await press(root, 'Change: Second');
    expect((dialog().querySelector('[name="price"]') as HTMLInputElement).value).toBe('20000');
    await pick(dialog(), 'energy', 'POWER');
    await enter(dialog(), 'uses', '16');
    expect(text(dialog())).toContain('kWh per 100 km');
    dialog().querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    expect(saved()[1].cars.map((c: any) => [c.name, c.energy, c.uses])).toEqual([['Blue one', 'PETROL', 5], ['Second', 'POWER', 16], ['Third', 'PETROL', 5]]);

    await press(root, 'Remove: Second');
    expect(saved()[1].cars.map((c: any) => c.name)).toEqual(['Blue one', 'Third']);
    toasts[0].action.run();
    await settle();
    expect(saved()[1].cars.map((c: any) => c.name)).toEqual(['Blue one', 'Second', 'Third']);
  });

  it('needs the kilometres before it compares', async () => {
    assetCostsApi.get.mockResolvedValue(costs({ km: null }));
    const root = await mount();
    expect(root.querySelector('.said')).toBeNull();
    expect(plans(root)[1]).toMatch(/^Blue one Type in how much you drive a year/);
    await enter(root, 'kmPerYear', '12000');
    expect(saved()[1]).toMatchObject({ kmPerYear: 12000 });
    expect(text(root.querySelector('.said'))).toContain('costs least');
    await enter(root, 'kmPerYear', '');
    expect(saved()[1]).toMatchObject({ kmPerYear: null });
    expect(root.querySelector('.said')).toBeNull();
  });

  it('warns when none of it is known to be fuel', async () => {
    const root = await mount();
    expect(text(root)).not.toContain('marked as fuel');
    el.remove();
    assetCostsApi.get.mockResolvedValue({ ...costs(), categories: [{ id: 'petrol', isFuel: false }] });
    const other = await mount();
    expect(text(other)).toContain('None of what Small car costs you is marked as fuel.');
    expect(other.querySelector('.link')!.getAttribute('href')).toBe('ownership?id=car');
  });

  it('counts the age of theirs from the day it became theirs, and says so', async () => {
    assetsApi.getAll.mockResolvedValue([{ id: 'car', name: 'Small car', kind: 'CAR', worth: 10000, yearlyChange: null, values: [] }]);
    const root = await mount();
    expect(text(root.querySelector('details'))).toMatch(/About 16 % a year .* counting from the day it became yours\. If it was not new then, it loses less\./);
  });

  it('shows what is taken as known, and what can be changed about it', async () => {
    const root = await mount();
    const known = text(root.querySelector('details'));
    expect(known).toContain('As in the last twelve complete months. Fuel changes with the kilometres you type in.');
    expect(known).toMatch(/Worth now€10,000 Fuel or charging€1,200 a year Car insurance€500 a year/);
    expect(known).toContain('You said 15 % for this car.');
    const before = plans(root)[0];
    await enter(root, 'repairs', '600');
    expect(saved()[1]).toMatchObject({ repairs: 600 });
    expect(plans(root)[0]).not.toBe(before);
    expect(plans(root)[0]).toContain('Insurance, garage and the rest€92');
  });
});

describe('when there is nothing to compare', () => {
  it('sends them to say what the car costs first', async () => {
    assetCostsApi.get.mockResolvedValue(costs({ chosen: false, year: null }));
    const root = await mount();
    expect(text(root)).toContain('PriPerFin has to know first what Small car costs you.');
    expect(root.querySelector('.empty a')!.getAttribute('href')).toBe('ownership?id=car');
    expect(assetCostsApi.getComparison).not.toHaveBeenCalled();
  });

  it('is only for cars, and takes the first without a name for it', async () => {
    const root = await mount('?id=flat');
    expect(text(root)).toContain('Only a car of yours can be compared.');
    el.remove();
    expect(text(await mount(''))).toContain('Keep Small car');
  });

  it('says when it could not be loaded or saved', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    assetCostsApi.setComparison.mockRejectedValueOnce(new Error('full'));
    const root = await mount();
    await pick(root, 'years', '3');
    expect(text(root.querySelector('[role="alert"]'))).toBe('Could not save: full');
    // The next one goes through
    await pick(root, 'years', '7');
    expect(root.querySelector('[role="alert"]')).toBeNull();
    el.remove();
    assetCostsApi.get.mockRejectedValue(new Error('down'));
    expect(text((await mount()).querySelector('[role="alert"]'))).toBe('Could not load the comparison: down');
  });
});
