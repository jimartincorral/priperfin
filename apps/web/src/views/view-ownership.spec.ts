import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n/i18n';

const { assetCostsApi, assetsApi } = vi.hoisted(() => ({
  assetCostsApi: { get: vi.fn(), setCosts: vi.fn(), setPayment: vi.fn(), setReading: vi.fn(), removeReading: vi.fn() },
  assetsApi: { getAll: vi.fn(), update: vi.fn() },
}));
vi.mock('../api/client', () => ({ assetCostsApi, assetsApi }));

const pay = (id: string, extra = {}) => ({ id, day: '2026-11-24', description: `PETROL ${id}`, amount: 60, ...extra });
const petrol = { kind: 'category', id: 'petrol', name: 'Petrol', icon: '⛽', amount: 720, payments: Array.from({ length: 8 }, (_, i) => pay(`p${i}`)) };
const garage = { kind: 'category', id: 'garage', name: 'Garage', icon: '🔧', amount: 240, payments: [pay('g', { description: 'GARAGE', amount: 240 })] };
const interest = { kind: 'loan', id: 'l', name: 'Car loan', icon: null, amount: 360, payments: [pay('i', { description: 'LOAN' })] };
const span = { from: '2025-12-01', to: '2026-11-30', months: 12, total: 3720, perMonth: 310, lost: 2400, gained: 0 };
const nobody = { categoryIds: [], recurringIds: [], fuelIds: [] };
const car = (extra = {}) => ({
  id: 'car', name: 'Small car', kind: 'CAR', since: '2024-01-05', soldOn: null, chosen: true, changes: true,
  year: { ...span, paidPerMonth: 280, parts: [petrol, garage, interest] },
  years: [{ ...span, from: '2026-01-01', to: '2026-12-28' }, { ...span, from: '2025-10-01', to: '2025-12-31', months: 3 }],
  readings: [], km: null, asks: [], likely: nobody, ...extra,
});
const flat = (extra = {}) => ({
  ...car(), id: 'flat', name: 'Flat', kind: 'HOME', chosen: false, year: null, years: [], ...extra,
});
const cat = (id: string, own: number, extra = {}) => ({ id, name: id, icon: '', parentId: null, assetId: null, isFuel: false, own, ...extra });
const costs = (extra = {}) => ({
  assets: [car(), flat()],
  categories: [cat('petrol', 60, { assetId: 'car', isFuel: true }), cat('garage', 20), cat('power', 75)],
  bills: [{ id: 'policy', name: 'Home insurance', ended: false, assetId: null, monthly: 25 }],
  loans: [{ id: 'l', name: 'Car loan', assetId: 'car' }, { id: 'm', name: 'Mortgage', assetId: null }],
  ...extra,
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
  await import('./view-ownership');
  el = document.createElement('view-ownership');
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
const enter = async (root: ShadowRoot, name: string, value: string) => {
  const input = root.querySelector(`[name="${name}"]`) as HTMLInputElement;
  input.value = value;
  input.dispatchEvent(new Event(input.type === 'date' ? 'change' : 'input'));
  await settle();
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T12:00:00') });
  i18n.setLocale('en');
  localStorage.setItem('priperfin_currency', 'EUR');
  toasts = [];
  window.addEventListener('priperfin-notify', onToast);
  assetCostsApi.get.mockResolvedValue(costs());
  assetsApi.getAll.mockResolvedValue([{ id: 'car', name: 'Small car', kind: 'CAR', worth: 9000, yearlyChange: null, values: [{ day: '2024-01-05', value: 14000 }], valuedOn: '2024-01-05' }]);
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

describe('what a car costs', () => {
  it('says it per month and in all, with what leaves the accounts apart', async () => {
    const root = await mount();
    const all = text(root.querySelector('.columns'));
    expect(all).toContain('€310 a month');
    expect(all).toContain('In these 12 months€3,720');
    expect(all).toContain('Leaves your accounts a month€280');
    expect(all).toContain('Of a loan payment only the interest is a cost');
    expect([...root.querySelectorAll('.parts > li')].map((li) => text(li))).toEqual([
      expect.stringMatching(/^Value it lost ?€2,400 €200/),
      expect.stringMatching(/Petrol ?€720 · 8 payments €60/),
      expect.stringMatching(/^Car loan: interest ?€360 · 1 payment €30/),
      expect.stringMatching(/Garage ?€240 · 1 payment €20/),
    ]);
    expect(text(root)).toMatch(/2026 so far.*2025, 3 months/);
  });

  it('compares a car with another, and nothing else', async () => {
    let root = await mount();
    expect(root.querySelector('a[href="car-choice?id=car"]')).not.toBeNull();
    el.remove();
    assetCostsApi.get.mockResolvedValue(costs({ assets: [flat({ chosen: true, year: { ...span, paidPerMonth: 300, parts: [garage] } })] }));
    root = await mount('');
    expect(root.querySelector('a[href^="car-choice"]')).toBeNull();
  });

  it('does not take off what a home gained', async () => {
    assetCostsApi.get.mockResolvedValue(costs({ assets: [flat({ chosen: true, year: { ...span, lost: 0, gained: 5000, paidPerMonth: 300, parts: [garage] } })] }));
    const root = await mount('');
    expect(text(root)).toContain('It gained €5,000 in value. That is not taken off');
    expect(text(root)).toContain('€310 a month');
  });

  it('leaves one payment out, and takes that back as it was', async () => {
    const root = await mount();
    await press(root, 'Petrol');
    expect(root.querySelectorAll('.payments > li')).toHaveLength(6);
    await press(root, 'Show all 8');
    expect(root.querySelectorAll('.payments > li')).toHaveLength(8);
    await press(root, 'Not a cost of this: PETROL p7');
    expect(assetCostsApi.setPayment).toHaveBeenLastCalledWith('p7', null, true);
    expect(assetCostsApi.get).toHaveBeenCalledTimes(2);
    expect(toasts[0].message).toBe('It no longer counts for Small car');
    // Its category says it, so it needs nothing of its own
    toasts[0].action.run();
    await settle();
    expect(assetCostsApi.setPayment).toHaveBeenLastCalledWith('p7', null, false);

    // The category of this one says nothing: it was said for the payment itself
    await press(root, 'Garage');
    await press(root, 'Not a cost of this: GARAGE');
    toasts[1].action.run();
    await settle();
    expect(assetCostsApi.setPayment).toHaveBeenLastCalledWith('g', 'car', false);
  });

  it('never leaves out the interest of a loan', async () => {
    const root = await mount();
    await press(root, 'Car loan: interest');
    expect(root.querySelectorAll('.payments > li')).toHaveLength(1);
    expect(root.querySelector('.payments button')).toBeNull();
  });

  it('asks whether a large payment was part of the price', async () => {
    assetCostsApi.get.mockResolvedValue(costs({ assets: [car({ asks: [pay('d', { day: '2024-01-04', amount: 4000, description: 'CAR DEALER' })] })] }));
    const root = await mount();
    expect(text(root)).toMatch(/Was €4,000\.00 on .*Jan 4.* part of the price\? CAR DEALER/);
    await press(root, 'Part of the price');
    expect(assetCostsApi.setPayment).toHaveBeenLastCalledWith('d', null, true);
    await press(root, 'No, a cost');
    expect(assetCostsApi.setPayment).toHaveBeenLastCalledWith('d', 'car', false);
  });

  it('says that a car loses value when nothing is known about it', async () => {
    assetCostsApi.get.mockResolvedValue(costs({ assets: [car({ changes: false })] }));
    const root = await mount();
    expect(text(root)).toContain('What a car loses in value is often its largest cost');
    await press(root, 'Type it in');
    expect(inside('asset-editor').querySelector('form')).not.toBeNull();
  });

  it('shows why something could not be saved, and what it is now', async () => {
    assetCostsApi.setPayment.mockRejectedValue(new Error('No connection'));
    const root = await mount();
    await press(root, 'Garage');
    await press(root, 'Not a cost of this: GARAGE');
    expect(text(root.querySelector('[role="alert"]'))).toBe('Could not save: No connection');
    expect(toasts).toEqual([]);
    assetCostsApi.get.mockRejectedValue(new Error('No connection'));
    await el.load();
    await el.updateComplete;
    expect(text(root)).toContain('Could not load what it costs: No connection');
  });
});

describe('choosing what belongs to it', () => {
  it('opens by its link, with the likely ones ticked the first time', async () => {
    assetCostsApi.get.mockResolvedValue(costs({
      assets: [car(), flat({ likely: { categoryIds: ['power'], recurringIds: ['policy'], fuelIds: [] } })],
    }));
    await mount('?id=flat&choose=1');
    const dialog = inside('asset-costs-editor');
    const boxes = () => Object.fromEntries([...dialog.querySelectorAll('label')].map((l) => [text(l), (l.querySelector('input') as HTMLInputElement).checked]));
    expect(text(dialog)).toContain('What belongs to Flat?');
    expect(boxes()).toEqual({
      'power Suggested €75': true, [Object.keys(boxes()).find((k) => k.startsWith('petrol'))!]: false, 'garage €20': false,
      'Home insurance Suggested €25': true,
    });
    expect(text(dialog)).toContain('Counts for Small car now');
    // Only a car runs on fuel
    expect(dialog.querySelector('.fuel')).toBeNull();
    await submit(dialog);
    expect(assetCostsApi.setCosts).toHaveBeenCalledWith('flat', { categoryIds: ['power'], recurringIds: ['policy'], fuelIds: [] });
    expect(dialog.querySelector('form')).toBeNull();
    expect(assetCostsApi.get).toHaveBeenCalledTimes(2);
  });

  it('shows what counts by itself, and asks which one is fuel', async () => {
    const root = await mount();
    await press(root, 'Change what belongs to it');
    const dialog = inside('asset-costs-editor');
    const loan = dialog.querySelector('.fixed')!;
    expect(text(loan)).toContain('Car loan: interest');
    expect((loan.querySelector('input') as HTMLInputElement).disabled).toBe(true);
    const chips = () => [...dialog.querySelectorAll('.chip')].map((c) => [text(c), c.getAttribute('aria-pressed')]);
    expect(chips()).toEqual([['petrol', 'true']]);
    const box = [...dialog.querySelectorAll('label')].find((l) => text(l).startsWith('garage'))!.querySelector('input') as HTMLInputElement;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    await settle();
    expect(chips()).toEqual([['petrol', 'true'], ['garage', 'false']]);
    assetCostsApi.setCosts.mockRejectedValueOnce(new Error('No connection'));
    await submit(dialog);
    expect(text(dialog.querySelector('[role="alert"]'))).toBe('Could not save: No connection');
    await press(dialog, 'Cancel');
    expect(dialog.querySelector('form')).toBeNull();
  });

  it('starts with the question when nothing was said, and points to a loose loan', async () => {
    const root = await mount('?id=flat');
    expect(text(root)).toContain('Say which categories and bills are for it');
    expect(root.querySelector('.parts')).toBeNull();
    expect(text(root)).toContain('Mortgage does not say what it paid for. If it was for Flat');
    expect(root.querySelector('a.link')!.getAttribute('href')).toBe('loans?loan=m');
    await press(root, 'Small car');
    expect(text(root)).toContain('€310 a month');
    expect(text(root)).not.toContain('Mortgage does not say');
  });

  it('leads to Reports when there is nothing to show', async () => {
    assetCostsApi.get.mockResolvedValue(costs({ assets: [] }));
    const root = await mount('');
    expect(text(root)).toContain('Add your home or your car under Reports');
    expect(root.querySelector('.empty a')!.getAttribute('href')).toBe('reports?view=time');
  });
});

describe('the kilometres of a car', () => {
  const readings = ['2026-12-01', '2026-06-01', '2025-12-01', '2025-06-01'].map((day, i) => ({ day, km: 40000 - i * 5000 }));

  it('are asked for, and say what each costs', async () => {
    const root = await mount();
    const card = inside('odometer-readings');
    expect(text(card)).toContain('Type in what the odometer says now and then');
    await press(card, 'Add a reading');
    await enter(card, 'km', '30150');
    await submit(card);
    expect(assetCostsApi.setReading).toHaveBeenCalledWith('car', '2026-12-28', 30150, undefined);
    expect(card.querySelector('form')).toBeNull();

    assetCostsApi.get.mockResolvedValue(costs({ assets: [car({ readings, km: { perYear: 10000, each: 0.38, fuel: 0.12 } })] }));
    await el.load();
    await settle();
    expect(text(inside('odometer-readings'))).toMatch(/Each kilometre, all in€0\.38 Of which fuel€0\.12 Driven a year10,000 km/);
    expect(root.querySelectorAll('odometer-readings')).toHaveLength(1);
  });

  it('are corrected and deleted, with the reason when one does not fit', async () => {
    assetCostsApi.get.mockResolvedValue(costs({ assets: [car({ readings })] }));
    await mount();
    const card = inside('odometer-readings');
    expect(card.querySelectorAll('li')).toHaveLength(3);
    await press(card, 'Show all 4');
    expect(card.querySelectorAll('li')).toHaveLength(4);
    await press(card, 'Correct this reading: Dec 1');
    await enter(card, 'day', '2026-12-02');
    assetCostsApi.setReading.mockRejectedValueOnce(new Error('An odometer never goes back'));
    await submit(card);
    expect(assetCostsApi.setReading).toHaveBeenLastCalledWith('car', '2026-12-02', 40000, '2026-12-01');
    expect(text(card.querySelector('[role="alert"]'))).toBe('Could not save: An odometer never goes back');
    expect(card.querySelector('form')).not.toBeNull();
    await press(card, 'Cancel');
    await press(card, 'Delete this reading: Jun 1');
    expect(assetCostsApi.removeReading).toHaveBeenCalledWith('car', '2026-06-01');
  });

  it('are not asked for a home', async () => {
    const root = await mount('?id=flat');
    expect(root.querySelector('odometer-readings')).toBeNull();
  });
});
