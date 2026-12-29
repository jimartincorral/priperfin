import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n/i18n';

const { searchApi } = vi.hoisted(() => ({ searchApi: { find: vi.fn() } }));
vi.mock('../api/client', () => ({ searchApi }));

const tx = (id: string, over: object = {}) => ({
  id, day: '2025-05-06', amount: -100, matched: -100, description: `Garage ${id}`, notes: null,
  category: { name: 'Car', icon: '🚗', parentName: null }, accountName: 'Current', pending: false, exceptional: false, kind: null, ...over,
});
const result = (over: object = {}) => ({
  count: 3, transfers: 0, paid: 300, received: 0, notSpending: 0, first: '2024-02-01', last: '2026-05-06',
  years: [
    { year: 2026, count: 2, paid: 200, received: 0 },
    { year: 2025, count: 0, paid: 0, received: 0 },
    { year: 2024, count: 1, paid: 100, received: 0 },
  ],
  listed: 3, transactions: [tx('a'), tx('b'), tx('c')], ...over,
});
const none = result({ count: 0, paid: 0, first: null, last: null, years: [], listed: 0, transactions: [] });

const settle = async (el: any, ms = 10) => {
  await new Promise((r) => setTimeout(r, ms));
  await el.updateComplete;
};
const text = (el: any) => el.renderRoot.textContent.replace(/\s+/g, ' ');
const all = (el: any, selector: string) => [...el.renderRoot.querySelectorAll(selector)] as HTMLElement[];
/** What the screen last wrote as the page's address. */
const address = () => vi.mocked(window.history.replaceState).mock.lastCall?.[2];
const type = (el: any, value: string) => {
  const input = el.renderRoot.querySelector('input');
  input.value = value;
  input.dispatchEvent(new Event('input'));
};

async function mount(search = '', mobile = false) {
  Object.assign(window.location, { pathname: '/search', search });
  vi.stubGlobal('matchMedia', () => ({ matches: mobile, addEventListener() {}, removeEventListener() {} }));
  await import('./view-search');
  const el = document.createElement('view-search') as any;
  document.body.appendChild(el);
  await settle(el);
  return el;
}

describe('view-search', () => {
  beforeEach(() => {
    i18n.setLocale('en');
    localStorage.setItem('priperfin_currency', 'EUR');
    searchApi.find.mockReset().mockResolvedValue(result());
    vi.spyOn(window.history, 'replaceState').mockImplementation(() => {});
  });
  afterEach(() => {
    document.body.innerHTML = '';
    localStorage.removeItem('priperfin_currency');
    Object.assign(window.location, { pathname: '/', search: '' });
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('explains itself and asks nothing until something is typed', async () => {
    const el = await mount();
    expect(text(el)).toContain('Finds any transaction');
    expect(searchApi.find).not.toHaveBeenCalled();
  });

  it('finds what the address says, with each year', async () => {
    const el = await mount('?q=garage');
    expect(searchApi.find).toHaveBeenCalledWith('garage', { year: null, limit: 50 });
    expect(text(el)).toContain('€300.00 paid');
    const years = all(el, '.year');
    expect(years.map((y) => y.querySelector('.name')!.textContent)).toEqual(['2026', '2025', '2024']);
    expect((years[1] as HTMLButtonElement).disabled).toBe(true);
    expect(years[2].querySelector<HTMLElement>('.bar')!.style.width).toBe('50%');
    expect(all(el, '.found')[0].getAttribute('href')).toBe('./?mode=month&month=5&year=2025&tx=a');
  });

  it('waits for the typing to stop and keeps the words in the address', async () => {
    const el = await mount();
    type(el, 'gar');
    type(el, 'garage');
    expect(address()).toBe('/search?q=garage');
    expect(searchApi.find).not.toHaveBeenCalled();
    await settle(el, 300);
    expect(searchApi.find).toHaveBeenCalledTimes(1);
  });

  it('lists one year, and all again', async () => {
    const el = await mount('?q=garage');
    searchApi.find.mockResolvedValue(result({ listed: 1, transactions: [tx('c')] }));
    all(el, '.year')[2].click();
    await settle(el);
    expect(searchApi.find).toHaveBeenLastCalledWith('garage', { year: 2024, limit: 50 });
    expect(address()).toBe('/search?q=garage&in=2024');
    expect(all(el, '.year')[2].getAttribute('aria-pressed')).toBe('true');
    expect(text(el)).toContain('In 2024');
    all(el, '.link')[0].click();
    await settle(el);
    expect(searchApi.find).toHaveBeenLastCalledWith('garage', { year: null, limit: 50 });
  });

  it('forgets the year when other words are typed', async () => {
    const el = await mount('?q=garage&in=2024');
    expect(searchApi.find).toHaveBeenCalledWith('garage', { year: 2024, limit: 50 });
    type(el, 'shop');
    await settle(el, 300);
    expect(searchApi.find).toHaveBeenLastCalledWith('shop', { year: null, limit: 50 });
  });

  it('ignores an answer that comes too late', async () => {
    let late!: (r: object) => void;
    searchApi.find.mockReturnValueOnce(new Promise((r) => (late = r)));
    const el = await mount('?q=ga');
    type(el, 'garage');
    await settle(el, 300);
    late(none);
    await settle(el);
    expect(text(el)).toContain('€300.00 paid');
  });

  it('shows more when asked', async () => {
    searchApi.find.mockResolvedValue(result({ listed: 120 }));
    const el = await mount('?q=garage');
    expect(text(el)).toContain('3 of 120');
    all(el, '.foot button')[0].click();
    expect(searchApi.find).toHaveBeenLastCalledWith('garage', { year: null, limit: 100 });
  });

  it('says how much of a split transaction it is', async () => {
    searchApi.find.mockResolvedValue(result({ transactions: [tx('a', { matched: -30 })] }));
    const el = await mount('?q=garage');
    expect(all(el, '.amount')[0].textContent!.replace(/\s+/g, ' ').trim()).toBe('−€30.00 of €100.00');
  });

  it('says when there is nothing, and when it failed', async () => {
    searchApi.find.mockResolvedValue(none);
    const el = await mount('?q=zzz');
    expect(text(el)).toContain('Nothing found for “zzz”');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    searchApi.find.mockRejectedValue(new Error('No connection'));
    type(el, 'yyy');
    await settle(el, 300);
    expect(all(el, '[role=alert]')[0].textContent).toBe('Could not search: No connection');
  });

  it('lists what is exceptional, with words or without', async () => {
    const el = await mount('?exceptional=1');
    expect(searchApi.find).toHaveBeenCalledWith('', { year: null, limit: 50, exceptional: true });
    expect(text(el)).toContain('€300.00 paid');
    const [chip] = all(el, '.filters button');
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    type(el, 'garage');
    await settle(el, 300);
    expect(searchApi.find).toHaveBeenLastCalledWith('garage', { year: null, limit: 50, exceptional: true });
    expect(address()).toBe('/search?q=garage&exceptional=1');
    chip.click();
    await settle(el);
    expect(searchApi.find).toHaveBeenLastCalledWith('garage', { year: null, limit: 50 });
    expect(address()).toBe('/search?q=garage');
  });

  it('says how to mark one when none is', async () => {
    searchApi.find.mockResolvedValue(none);
    const el = await mount('?exceptional=1');
    expect(text(el)).toContain('No exceptional payments');
    expect(text(el)).toContain('tick Exceptional');
  });

  it('has a way back on the phone, and clears', async () => {
    const el = await mount('?q=garage', true);
    expect(el.renderRoot.querySelector('.m-appbar button').getAttribute('aria-label')).toBe('Back');
    all(el, '.clear')[0].click();
    await settle(el, 20);
    expect(address()).toBe('/search');
    expect(text(el)).toContain('Finds any transaction');
  });
});
