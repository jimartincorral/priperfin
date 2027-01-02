import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api/client', () => ({
  api: { get: vi.fn().mockResolvedValue([]) },
  bankSyncApi: {}, bankCheckApi: {}, investmentsApi: {}, loansApi: {},
}));

const payments = (count: number) => Array.from({ length: count }, (_, i) => ({
  id: `t${i}`, date: '2026-05-06', amount: '-10', description: `Shop ${i}`, categoryId: null, isTransfer: false, splits: [],
}));

describe('a long list on a computer', () => {
  let el: any;

  const drawn = () => [...el.shadowRoot.querySelectorAll('.d-row-desc')].map((e: any) => e.textContent.trim());
  const scrollTo = async (scrollTop: number) => {
    const scroller = el.shadowRoot.querySelector('.d-rows');
    scroller.scrollTop = scrollTop;
    scroller.dispatchEvent(new Event('scroll'));
    await el.updateComplete;
  };
  const show = async (count: number) => {
    await import('./view-expenses');
    el = document.createElement('view-expenses') as any;
    el.loadData = async () => undefined;
    document.body.append(el);
    el.isMobile = false;
    el.loading = false;
    // All the same day: the third order is by name
    el.transactions = payments(count);
    el.pageSize = count;
    await el.updateComplete;
  };

  beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => undefined));
  afterEach(() => {
    el.remove();
    vi.restoreAllMocks();
  });

  it('is drawn whole while it is not that long', async () => {
    await show(200);
    expect(drawn()).toHaveLength(200);
  });

  it('draws only what is near the screen, and the rest once it is scrolled there', async () => {
    await show(1500);
    const names = el.pagedTransactions.map((t: any) => t.description);
    expect(drawn().length).toBeLessThan(120);
    expect(drawn()).toEqual(names.slice(0, drawn().length));

    await scrollTo(1000 * 44);
    expect(drawn().length).toBeLessThan(120);
    expect(drawn()).toContain(names[1000]);
    expect(drawn()).not.toContain(names[0]);
  });

  it('selects all of them, drawn or not', async () => {
    await show(1500);
    el.shadowRoot.querySelector('.d-thead .d-checkbox').click();
    expect(el.selectedTransactions.size).toBe(1500);
  });

  it('keeps an open row with what was typed in it', async () => {
    await show(1500);
    el.shadowRoot.querySelector('.d-row').click();
    await el.updateComplete;
    const field = el.shadowRoot.querySelector('.d-row.open + * input');

    await scrollTo(1000 * 44);

    expect(el.shadowRoot.querySelector('.d-row.open + * input')).toBe(field);
  });

  it('does not sort again when nothing about the list changed', async () => {
    await show(1500);
    const rows = el.filteredTransactions;
    el.openRowId = 't3';
    expect(el.filteredTransactions).toBe(rows);
    el.filterText = 'shop 3';
    expect(el.filteredTransactions).not.toBe(rows);
    expect(el.filteredTransactions.every((t: any) => t.description.startsWith('Shop 3'))).toBe(true);
  });
});
