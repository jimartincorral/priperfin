import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api/client', () => ({ api: { get: vi.fn() }, bankSyncApi: {}, bankCheckApi: {}, investmentsApi: {}, loansApi: {} }));

const rows = Array.from({ length: 60 }, (_, i) => ({
  id: `t${i}`, date: '2025-05-06', amount: '-10', description: `Shop ${i}`, categoryId: null, isTransfer: false, splits: [],
}));

async function screen(mobile: boolean) {
  await import('./view-expenses');
  const el = document.createElement('view-expenses') as any;
  el.isMobile = mobile;
  el.transactions = [...rows];
  return el;
}

describe('opening a transaction found in all years', () => {
  afterEach(() => vi.restoreAllMocks());

  it('opens its row on the page it is on', async () => {
    const el = await screen(false);
    void el.openTransaction('t55');
    expect(el.openRowId).toBe('t55');
    expect(el.pagedTransactions.map((t: any) => t.id)).toContain('t55');
  });

  it('opens its sheet on the phone', async () => {
    const el = await screen(true);
    el.openTransactionSheet = vi.fn();
    void el.openTransaction('t3');
    expect(el.openTransactionSheet).toHaveBeenCalledWith(expect.objectContaining({ id: 't3' }));
  });

  it('does nothing when it is not there any more', async () => {
    const el = await screen(false);
    await el.openTransaction('gone');
    expect(el.openRowId).toBeFalsy();
  });
});
