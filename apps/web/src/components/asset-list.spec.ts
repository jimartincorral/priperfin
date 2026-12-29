import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n/i18n';

const { api, assetCostsApi, assetsApi, loansApi, autoBackupApi } = vi.hoisted(() => ({
  api: { download: vi.fn() },
  assetCostsApi: { get: vi.fn() },
  assetsApi: { getAll: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), setValue: vi.fn(), removeValue: vi.fn() },
  loansApi: { getAll: vi.fn() },
  autoBackupApi: { get: vi.fn(), setEnabled: vi.fn(), restore: vi.fn() },
}));
vi.mock('../api/client', () => ({ api, assetCostsApi, assetsApi, loansApi, autoBackupApi }));

const asset = (extra = {}) => ({
  id: 'home', name: 'Flat', kind: 'HOME', worth: 150000, yearlyChange: null, valuedOn: '2026-06-01',
  values: [{ day: '2026-06-01', value: 150000 }, { day: '2020-01-05', value: 120000 }], ...extra,
});
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
let el: any;
const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r));
  await el.updateComplete;
};
async function mount(tag: string) {
  await Promise.all([import('./asset-list'), import('./loan-list'), import('./auto-backups')]);
  el = document.createElement(tag);
  document.body.append(el);
  await settle();
  return el.shadowRoot as ShadowRoot;
}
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
  assetsApi.getAll.mockResolvedValue([asset()]);
  assetCostsApi.get.mockResolvedValue({ assets: [] });
});
afterEach(() => {
  el?.remove();
  vi.useRealTimers();
  vi.resetAllMocks();
  vi.restoreAllMocks();
  localStorage.removeItem('priperfin_currency');
});

describe('home and valuables', () => {
  it('says what each is worth and since when', async () => {
    assetsApi.getAll.mockResolvedValue([
      asset(),
      asset({ id: 'car', name: 'Car', kind: 'CAR', worth: 9200, yearlyChange: -15 }),
      asset({ id: 'old', name: 'Old car', kind: 'CAR', worth: 0, values: [{ day: '2026-06-01', value: 0 }, { day: '2020-01-05', value: 8000 }] }),
    ]);
    const root = await mount('asset-list');
    const [flat, car, old] = [...root.querySelectorAll('article')].map(text);
    expect(flat).toMatch(/Flat €150,000\.00 Value from .*Jun.*\./);
    expect(car).toMatch(/Car €9,200\.00 €150,000\.00 on .*Jun.*, going down 15% a year\./);
    expect(old).toMatch(/Not yours since .*Jun.*\./);
  });

  it('says what each costs, and is there without it when that fails', async () => {
    assetsApi.getAll.mockResolvedValue([asset(), asset({ id: 'car', name: 'Car', kind: 'CAR' }), asset({ id: 'ring', name: 'Ring', kind: 'OTHER' })]);
    const year = { from: '2025-12-01', to: '2026-11-30', months: 12, total: 4668, perMonth: 389, lost: 0, gained: 0, paidPerMonth: 205, parts: [{}] };
    assetCostsApi.get.mockResolvedValue({ assets: [{ id: 'car', year }, { id: 'home', year: null }, { id: 'ring', year: null }] });
    const root = await mount('asset-list');
    const links = () => [...root.querySelectorAll('a[href^="ownership"]')].map((a) => [a.getAttribute('href'), text(a).replace('chevron_right', '')]);
    expect(links()).toEqual([
      ['ownership?id=home', 'See what it costs you'], ['ownership?id=car', 'It costs you about €389 a month'],
    ]);
    assetCostsApi.get.mockRejectedValue(new Error('No connection'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    el.remove();
    const again = await mount('asset-list');
    expect(again.querySelectorAll('article')).toHaveLength(3);
    expect(again.querySelector('[role="alert"]')).toBeNull();
  });

  it('saves a new value and tells the screen around it', async () => {
    const root = await mount('asset-list');
    const changed = vi.fn();
    el.addEventListener('changed', changed);
    await press(root, 'Update value');
    await type(root, 'value', '155000');
    assetsApi.setValue.mockResolvedValue(undefined);
    await submit(root);
    expect(assetsApi.setValue).toHaveBeenCalledWith('home', '2026-12-28', 155000, undefined);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(root.querySelector('form')).toBeNull();
  });

  it('adds a car that loses value, bought some years ago', async () => {
    assetsApi.getAll.mockResolvedValue([]);
    const root = await mount('asset-list');
    await press(root, 'Add something you own');
    const editor = root.querySelector('asset-editor')!.shadowRoot!;
    await type(editor, 'name', 'Car');
    await type(editor, 'kind', 'CAR');
    await type(editor, 'worth', '9000');
    await type(editor, 'change', '-15');
    assetsApi.create.mockResolvedValue({ id: 'car' });
    await submit(editor);
    expect(assetsApi.create).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Car', kind: 'CAR', yearlyChange: -15, worth: { day: '2026-12-28', value: 9000 },
    }));
  });

  describe('typed in wrong', () => {
    const edit = async (values?: object[]) => {
      if (values) assetsApi.getAll.mockResolvedValue([asset({ values })]);
      const root = await mount('asset-list');
      await press(root, 'Edit');
      return root.querySelector('asset-editor')!.shadowRoot as ShadowRoot;
    };
    const field = (root: ShadowRoot, name: string) => root.querySelector(`[name="${name}"]`) as HTMLInputElement;

    it('the day it became theirs is corrected with the rest', async () => {
      const editor = await edit();
      expect([field(editor, 'since').value, field(editor, 'paid').value]).toEqual(['2020-01-05', '120000']);
      // Not after the next value
      expect(field(editor, 'since').max).toBe('2026-05-31');
      await type(editor, 'since', '2019-03-20');
      await submit(editor);
      expect(assetsApi.update).toHaveBeenCalledWith('home', { name: 'Flat', kind: 'HOME', yearlyChange: null });
      expect(assetsApi.setValue).toHaveBeenCalledWith('home', '2019-03-20', 120000, '2020-01-05');
    });

    it('nothing is written about it when it stays', async () => {
      const editor = await edit();
      await type(editor, 'name', 'My flat');
      await submit(editor);
      expect(assetsApi.update).toHaveBeenCalledTimes(1);
      expect(assetsApi.setValue).not.toHaveBeenCalled();
    });

    it('an earlier day does not take away what it is worth now', async () => {
      const editor = await edit([{ day: '2026-06-01', value: 150000 }]);
      await type(editor, 'since', '2019-03-20');
      await type(editor, 'paid', '110000');
      await submit(editor);
      expect(assetsApi.setValue).toHaveBeenCalledWith('home', '2019-03-20', 110000, undefined);
    });

    it('any value is corrected in its place', async () => {
      const root = await mount('asset-list');
      await press(root, 'Details');
      const correct = root.querySelectorAll('[title="Correct this value"]');
      expect(correct).toHaveLength(2);
      (correct[1] as HTMLButtonElement).click();
      await settle();
      expect(root.querySelector('li form')).not.toBeNull();
      expect([field(root, 'value').value, field(root, 'day').value]).toEqual(['120000', '2020-01-05']);
      await type(root, 'day', '2020-02-05');
      await type(root, 'value', '121000');
      assetsApi.setValue.mockRejectedValueOnce(new Error('There is already a value for that day'));
      await submit(root);
      expect(text(root.querySelector('.error'))).toBe('Could not save: There is already a value for that day');
      expect(field(root, 'value').value).toBe('121000');
      await submit(root);
      expect(assetsApi.setValue).toHaveBeenLastCalledWith('home', '2020-02-05', 121000, '2020-01-05');
      expect(root.querySelector('form')).toBeNull();
    });
  });

  it('keeps the last value it has', async () => {
    assetsApi.getAll.mockResolvedValue([asset({ values: [{ day: '2026-06-01', value: 150000 }] })]);
    const root = await mount('asset-list');
    await press(root, 'Details');
    expect(root.querySelector('[title="Delete this value"]')).toBeNull();
  });
});

it('lists the loans, with those that wait for an answer', async () => {
  const likely = [{ id: 'n1' }, { id: 'n2' }];
  const questions = [{ id: 'x', from: 'new', day: '2026-12-10', amount: 5000 }];
  loansApi.getAll.mockResolvedValue([
    { id: 'l', name: 'Mortgage', owed: 100000, next: { due: '2027-01-05', amount: 665.52 }, endsOn: '2042-09-05', likely, questions },
    { id: 'p', name: 'Car', owed: 0, next: null, endsOn: null, likely: [], questions: [] },
  ]);
  const root = await mount('loan-list');
  const [first, second] = [...root.querySelectorAll('.d-panel > a')];
  expect(first.getAttribute('href')).toBe('loans?loan=l');
  expect(text(first)).toMatch(/^Mortgage €665\.52 on .*5.*\. Ends in September 2042\. The €5,000\.00 of .*10.* looks like an early repayment of Mortgage\. What did it change\? 2 payments look like this loan’s\. €100,000\.00/);
  expect(text(second)).toMatch(/^Car Paid off €0\.00/);
});

describe('automatic backups', () => {
  const day = (n: number) => `2026-12-${String(n).padStart(2, '0')}T06:00:00.000Z`;
  const backups = (count: number) => Array.from({ length: count }, (_, i) => ({ filename: `auto_${28 - i}.tar`, at: day(28 - i), size: 2048 }));

  it('lists the last ones, and all of them on request', async () => {
    autoBackupApi.get.mockResolvedValue({ enabled: true, kept: 14, backups: backups(7) });
    const root = await mount('auto-backups');
    expect(text(root)).toContain('PriPerFin keeps the last 14');
    expect(root.querySelectorAll('li')).toHaveLength(5);
    await press(root, 'Show all 7');
    expect(root.querySelectorAll('li')).toHaveLength(7);
  });

  it('is switched off without losing those there are', async () => {
    autoBackupApi.get.mockResolvedValue({ enabled: true, kept: 14, backups: backups(1) });
    autoBackupApi.setEnabled.mockResolvedValue({ enabled: false, kept: 14, backups: backups(1) });
    const root = await mount('auto-backups');
    const box = root.querySelector('input') as HTMLInputElement;
    box.checked = false;
    box.dispatchEvent(new Event('change'));
    await settle();
    expect(autoBackupApi.setEnabled).toHaveBeenCalledWith(false);
    expect(root.querySelectorAll('li')).toHaveLength(1);
  });

  it('puts the switch back when it could not change it', async () => {
    autoBackupApi.get.mockResolvedValue({ enabled: true, kept: 14, backups: [] });
    autoBackupApi.setEnabled.mockRejectedValue(new Error('no connection'));
    const root = await mount('auto-backups');
    const box = root.querySelector('input') as HTMLInputElement;
    box.checked = false;
    box.dispatchEvent(new Event('change'));
    await settle();
    expect(box.checked).toBe(true);
    expect(text(root.querySelector('.error'))).toBe('Could not change the automatic backups: no connection');
  });

  it('restores only after asking, and says what went wrong', async () => {
    autoBackupApi.get.mockResolvedValue({ enabled: true, kept: 14, backups: backups(1) });
    const root = await mount('auto-backups');
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await press(root, 'Restore');
    expect(autoBackupApi.restore).not.toHaveBeenCalled();
    ask.mockReturnValue(true);
    autoBackupApi.restore.mockRejectedValue(new Error('it is damaged'));
    await press(root, 'Restore');
    expect(autoBackupApi.restore).toHaveBeenCalledWith('auto_28.tar');
    expect(text(root.querySelector('.error'))).toContain('it is damaged');
  });
});
