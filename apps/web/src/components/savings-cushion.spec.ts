import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n/i18n';

const { cushionApi, goalsApi } = vi.hoisted(() => ({
  cushionApi: { get: vi.fn(), setEssentials: vi.fn(), setGoal: vi.fn() },
  goalsApi: { list: vi.fn() },
}));
vi.mock('../api/client', () => ({ cushionApi, goalsApi }));

const category = (id: string, own: number, over: object = {}) =>
  ({ id, name: id, icon: '', parentId: null, isEssential: false, own, monthly: own, ...over });
const cushion = (over: object = {}) => ({
  source: 'followed', savings: 9000, monthly: { all: 1500, essential: 900 }, from: '2026-01', to: '2026-12', knownFrom: '2026-02',
  points: [
    { day: '2026-11-30', savings: 6000, all: 4, essential: null },
    { day: '2026-12-31', savings: 7500, all: 5, essential: 8.3 },
    { day: '2027-01-10', savings: 9000, all: 6, essential: 10 },
  ],
  categories: [
    category('Home', 0, { monthly: 600, isEssential: true }),
    category('Rent', 500, { parentId: 'Home', isEssential: true }),
    category('Power', 100, { parentId: 'Home', isEssential: true }),
    category('Fun', 400),
  ],
  loans: 300, exceptional: 0, goal: null, ...over,
});

const text = (el: Element | ShadowRoot | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
let el: any;
const settle = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r));
  await el.updateComplete;
};
async function mount(data: object, props: object = {}) {
  cushionApi.get.mockResolvedValue(data);
  await import('./savings-cushion');
  el = Object.assign(document.createElement('savings-cushion'), props);
  document.body.append(el);
  await settle();
  return el.shadowRoot as ShadowRoot;
}
const press = async (root: ShadowRoot, label: string) => {
  const button = [...root.querySelectorAll('button')].find((b) => text(b) === label);
  if (!button) throw new Error(`No button "${label}"`);
  button.click();
  await settle();
};
const dialog = (root: ShadowRoot, name: string) => root.querySelector(name)!.shadowRoot as ShadowRoot;
const figures = (root: ShadowRoot) => [...root.querySelectorAll('.figures > .figure')].map(text);

beforeEach(() => {
  vi.resetAllMocks();
  i18n.setLocale('en');
  localStorage.setItem('priperfin_currency', 'EUR');
  goalsApi.list.mockResolvedValue([]);
});
afterEach(() => { document.body.innerHTML = ''; });

describe('savings-cushion', () => {
  it('says how long the savings last, as now and with the essentials, and how that changed', async () => {
    const root = await mount(cushion());
    expect(figures(root)).toEqual(['6 months living as you do now €1,500 a month', '10 months with only the essentials €900 a month']);
    const chart = root.querySelector('time-chart') as any;
    expect(chart.points.map((p: any) => p.value)).toEqual([4, 5, 6]);
    expect(chart.points[2]).toMatchObject({ title: 'Today', details: [{ label: 'Only the essentials', value: 10 }] });
    expect(chart.comparison.values).toEqual([null, 8.3, 10]);
    expect(chart.references).toEqual([]);
  });

  it('asks for the essentials while nobody said what they are', async () => {
    const points = cushion().points.map((p) => ({ ...p, essential: null }));
    const root = await mount(cushion({ monthly: { all: 1500, essential: null }, points }));
    expect(figures(root)).toHaveLength(1);
    expect(text(root)).toContain('Say what you could not do without');
    expect((root.querySelector('time-chart') as any).comparison).toBeNull();
    await press(root, 'Choose the essentials');
    expect(dialog(root, 'cushion-essentials').querySelector('[role=dialog]')).not.toBeNull();
  });

  it('draws the goal in the chart and says what it needs', async () => {
    const root = await mount(cushion({ goal: { id: 'g', months: 6, essential: true } }));
    expect(text(root.querySelector('.goal'))).toContain('Your goal: 6 months of the essentials, €5,400. Open Goals');
    expect((root.querySelector('time-chart') as any).references).toEqual([{ label: 'Goal, only the essentials:', values: [6, 6, 6] }]);
  });

  it('needs not say which line the goal is for when there is one', async () => {
    const points = cushion().points.map((p) => ({ ...p, essential: null }));
    const root = await mount(cushion({ monthly: { all: 1500, essential: null }, points, goal: { id: 'g', months: 3, essential: false } }));
    expect((root.querySelector('time-chart') as any).references).toEqual([{ label: 'Goal:', values: [3, 3, 3] }]);
  });

  it('knows only today when the savings are typed in, and says how to see more', async () => {
    const root = await mount(cushion({ source: 'typed', points: [cushion().points[2]] }));
    expect(figures(root)).toHaveLength(2);
    expect(root.querySelector('time-chart')).toBeNull();
    expect(text(root)).toContain('Follow your savings accounts to see how this changes.');
  });

  it('says from when it can tell', async () => {
    const root = await mount(cushion({ monthly: { all: null, essential: null }, from: null, to: null, knownFrom: '2027-03', points: [] }));
    expect(text(root)).toContain('From March 2027, PriPerFin can tell how long your savings would last.');
    expect(root.querySelector('button')).toBeNull();
  });

  it('takes no room while nothing is recorded, and shows what went wrong', async () => {
    const root = await mount(cushion({ knownFrom: null }));
    expect(el.hasAttribute('hidden')).toBe(true);
    expect(text(root)).toBe('');
    cushionApi.get.mockRejectedValue(new Error('down'));
    await el.load();
    await settle();
    expect(el.hasAttribute('hidden')).toBe(false);
    expect(text(root.querySelector('[role=alert]'))).toBe('Could not load the safety cushion: down');
  });
});

describe('cushion-essentials', () => {
  const box = (root: ShadowRoot, name: string) =>
    [...root.querySelectorAll('.check')].find((c) => text(c).startsWith(name))!.querySelector('input') as HTMLInputElement;

  it('adds up what is ticked, with the loans always in it, and saves it', async () => {
    const root = await mount(cushion());
    await press(root, 'Change the essentials');
    const d = dialog(root, 'cushion-essentials');
    expect(box(d, 'Loan payments')).toMatchObject({ checked: true, disabled: true });
    expect(['Home', 'Rent', 'Power', 'Fun'].map((n) => box(d, n).checked)).toEqual([true, true, true, false]);
    expect(text(d.querySelector('.total'))).toBe('The essentials, a month €900');

    box(d, 'Power').click();
    await settle();
    expect(['Home', 'Rent', 'Power'].map((n) => box(d, n).checked)).toEqual([false, true, false]);
    expect(box(d, 'Home').indeterminate).toBe(true);
    expect(text(d.querySelector('.total'))).toBe('The essentials, a month €800');

    cushionApi.setEssentials.mockResolvedValue(cushion({ monthly: { all: 1500, essential: 800 } }));
    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    expect(cushionApi.setEssentials).toHaveBeenCalledWith(['Rent']);
    expect(d.querySelector('[role=dialog]')).toBeNull();
    expect(figures(root)[1]).toContain('€800 a month');
  });

  it('stays open with the reason when it cannot be saved', async () => {
    const root = await mount(cushion());
    await press(root, 'Change the essentials');
    const d = dialog(root, 'cushion-essentials');
    cushionApi.setEssentials.mockRejectedValue(new Error('down'));
    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    expect(text(d.querySelector('[role=alert]'))).toBe('Could not save: down');
  });
});

describe('cushion-goal', () => {
  const submit = async (d: ShadowRoot) => {
    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
  };
  const plain = { id: 'g1', name: 'Rainy day', follows: null, cushionMonths: null };
  const car = { id: 'g2', name: 'Car', follows: { kind: 'loan', id: 'l', name: 'Car', over: false }, cushionMonths: null };

  it('makes a new goal of the months chosen, after saying what it needs', async () => {
    const root = await mount(cushion());
    await press(root, 'Make it a goal');
    const d = dialog(root, 'cushion-goal');
    expect(text(d.querySelector('.amount'))).toContain('€9,000 now');
    expect(d.querySelector('select')).toBeNull();
    await press(d, '3');
    (d.querySelectorAll('input[type=radio]')[1] as HTMLInputElement).click();
    await settle();
    expect(text(d.querySelector('.amount'))).toContain('€2,700 now');
    cushionApi.setGoal.mockResolvedValue(cushion({ goal: { id: 'n', months: 3, essential: true } }));
    await submit(d);
    expect(cushionApi.setGoal).toHaveBeenCalledWith({ months: 3, essential: true, name: 'Safety cushion' });
    expect(text(root.querySelector('.goal'))).toContain('3 months of the essentials');
  });

  it('can use a goal there is, but not one that follows a payment', async () => {
    goalsApi.list.mockResolvedValue([plain, car]);
    const root = await mount(cushion());
    await press(root, 'Make it a goal');
    const d = dialog(root, 'cushion-goal');
    const select = d.querySelector('select') as HTMLSelectElement;
    expect([...select.options].map((o) => o.text)).toEqual(['A new goal', 'Rainy day']);
    select.value = 'g1';
    select.dispatchEvent(new Event('change'));
    await settle();
    expect(text(d)).toContain('It keeps its name and what is saved for it.');
    expect(d.querySelector('input[type=text]')).toBeNull();
    cushionApi.setGoal.mockResolvedValue(cushion());
    await submit(d);
    expect(cushionApi.setGoal).toHaveBeenCalledWith({ months: 6, essential: false, goalId: 'g1' });
  });

  it('changes the goal there is without asking which', async () => {
    const root = await mount(cushion({ goal: { id: 'g', months: 9, essential: true } }));
    await press(root, 'Change the goal');
    const d = dialog(root, 'cushion-goal');
    expect(goalsApi.list).not.toHaveBeenCalled();
    expect((d.querySelector('input[type=number]') as HTMLInputElement).value).toBe('9');
    expect(d.querySelector('input[type=text]')).toBeNull();
    cushionApi.setGoal.mockResolvedValue(cushion());
    await submit(d);
    expect(cushionApi.setGoal).toHaveBeenCalledWith({ months: 9, essential: true });
  });

  it.each(['', '0', '2.5', '61'])('does not save "%s" months', async (months) => {
    const root = await mount(cushion());
    await press(root, 'Make it a goal');
    const d = dialog(root, 'cushion-goal');
    const input = d.querySelector('input[type=number]') as HTMLInputElement;
    input.value = months;
    input.dispatchEvent(new Event('input'));
    await settle();
    expect((d.querySelector('button[type=submit]') as HTMLButtonElement).disabled).toBe(true);
    await submit(d);
    expect(cushionApi.setGoal).not.toHaveBeenCalled();
  });

  it('says what was exceptional and is not in the cost', async () => {
    expect(text(await mount(cushion()))).not.toContain('exceptional');
    el.remove();
    expect(text(await mount(cushion({ exceptional: 900 })))).toContain('Without €900 of exceptional payments. Show them');
  });

  it('offers the essentials only once they are chosen', async () => {
    const root = await mount(cushion({ monthly: { all: 1500, essential: null } }));
    await press(root, 'Make it a goal');
    const radios = [...dialog(root, 'cushion-goal').querySelectorAll('input[type=radio]')] as HTMLInputElement[];
    expect(radios.map((r) => r.disabled)).toEqual([false, true]);
  });
});
