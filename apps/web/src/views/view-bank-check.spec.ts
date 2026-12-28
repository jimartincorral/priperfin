import { beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n/i18n';

const { bankCheckApi, api } = vi.hoisted(() => ({
  bankCheckApi: { getAll: vi.fn(), correctStart: vi.fn(), ignore: vi.fn() },
  api: { patch: vi.fn() },
}));
vi.mock('../api/client', () => ({ bankCheckApi, api }));

const account = (balance: object = {}, sync: object = {}, over: object = {}) => ({
  accountId: 'a1',
  accountName: 'Current',
  accountType: 'DEBIT',
  bankName: 'Abanca',
  sync: { state: 'OK', lastSyncedAt: null, failedAt: null, message: null, daysLeft: 90, ...sync },
  balance: {
    state: 'MATCH', difference: 0, bank: 100, asOf: '2026-12-27', booked: true,
    lastMatch: null, since: null, always: false, causes: [], window: null, ...balance,
  },
  ...over,
});
const off = (causes: object[] = [], over: object = {}) =>
  account({
    state: 'OFF', difference: -45.1, since: '2026-12-12', lastMatch: '2026-12-10', causes,
    window: { from: '2026-12-03', to: '2026-12-16' }, ...over,
  });
const tx = (over: object = {}) => ({
  id: 't1', day: '2026-12-11', amount: -45.1, description: 'Market', pending: false, byHand: true, ...over,
});

const settle = async (el: any) => {
  await new Promise((r) => setTimeout(r, 10));
  await el.updateComplete;
};
const text = (el: any) => el.renderRoot.textContent.replace(/\s+/g, ' ');
const button = (el: any, label: string) =>
  [...el.renderRoot.querySelectorAll('button')].find((b: any) => b.textContent.trim() === label) as HTMLButtonElement;

async function mount(checks: object[], mobile = false) {
  bankCheckApi.getAll.mockResolvedValue(checks);
  vi.stubGlobal('matchMedia', () => ({ matches: mobile, addEventListener() {}, removeEventListener() {} }));
  await import('./view-bank-check');
  const el = document.createElement('view-bank-check') as any;
  document.body.appendChild(el);
  await settle(el);
  return el;
}

describe('view-bank-check', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    vi.clearAllMocks();
    localStorage.setItem('priperfin_currency', 'EUR');
    i18n.setLocale('en');
  });

  it('points to Settings when no account is linked', async () => {
    const el = await mount([]);
    expect(text(el)).toContain('No account is linked to a bank');
    expect(el.renderRoot.querySelector('.empty a').getAttribute('href')).toBe('settings?section=bankSync');
  });

  it('puts what needs attention first', async () => {
    const el = await mount([
      account(),
      off([], {}),
      account({}, { state: 'EXPIRED' }, { accountName: 'Savings' }),
    ].map((c, i) => ({ ...c, accountName: ['Fine', 'Off', 'Ended'][i] })));
    const names = [...el.renderRoot.querySelectorAll('h2')].map((h: any) => h.textContent);
    expect(names).toEqual(['Off', 'Ended', 'Fine']);
    expect(text(el)).toContain('Matches your bank');
  });

  it('corrects the starting balance only when asked, with the difference it showed', async () => {
    const start = { kind: 'start', month: null, current: 0, corrected: 950 };
    const el = await mount([off([start])]);
    expect(bankCheckApi.correctStart).not.toHaveBeenCalled();
    bankCheckApi.correctStart.mockResolvedValue([account()]);
    button(el, 'Start from €950.00').click();
    await settle(el);
    expect(bankCheckApi.correctStart).toHaveBeenCalledWith('a1', -45.1);
    expect(text(el)).toContain('Matches your bank');
  });

  it('moves a transaction here from another account', async () => {
    const el = await mount([off([{ kind: 'elsewhere', transactions: [tx({ accountName: 'Cash' })] }])], true);
    expect(text(el)).toContain('In Cash');
    api.patch.mockResolvedValue({});
    button(el, 'Move it here').click();
    await settle(el);
    expect(api.patch).toHaveBeenCalledWith('/transactions/t1', { accountId: 'a1' });
    expect(bankCheckApi.getAll).toHaveBeenCalledTimes(2);
  });

  it('shows both sides of a duplicate and the way to them', async () => {
    const twin = tx({ id: 't2', day: '2026-12-12', byHand: false });
    const el = await mount([off([{ kind: 'duplicate', transactions: [tx(), twin] }])]);
    expect(el.renderRoot.querySelectorAll('li')).toHaveLength(2);
    expect(text(el)).toContain('typed in');
    expect(el.renderRoot.querySelector('.cause a').getAttribute('href')).toBe(
      './?mode=custom&startDate=2026-12-11&endDate=2026-12-12&accountId=a1',
    );
  });

  it('leaves a difference, and takes that back', async () => {
    const el = await mount([off()]);
    expect(text(el)).toContain('Nothing explains it exactly');
    bankCheckApi.ignore.mockResolvedValue([account({ state: 'IGNORED', difference: -45.1 })]);
    button(el, 'Leave this difference').click();
    await settle(el);
    expect(bankCheckApi.ignore).toHaveBeenCalledWith('a1', -45.1);
    button(el, 'Report it again').click();
    await settle(el);
    expect(bankCheckApi.ignore).toHaveBeenLastCalledWith('a1', null);
  });

  it('shows the accounts as they are now after a refusal', async () => {
    const el = await mount([off()]);
    bankCheckApi.ignore.mockRejectedValue(new Error('changed'));
    bankCheckApi.getAll.mockResolvedValue([account()]);
    const heard = vi.fn();
    window.addEventListener('priperfin-notify', heard);
    button(el, 'Leave this difference').click();
    await settle(el);
    expect(heard.mock.calls[0][0].detail.message).toBe('Could not save the change: changed');
    expect(text(el)).toContain('Matches your bank');
  });

  it("tells what the bank answered when a sync fails, and doesn't compare an unknown card", async () => {
    const el = await mount([
      account({ state: 'UNKNOWN', bank: 1800 }, { state: 'FAILED', message: 'ASPSP_ERROR' }, { accountType: 'CREDIT' }),
    ]);
    expect(text(el)).toContain('The answer was: ASPSP_ERROR');
    expect(text(el)).toContain('Your bank reports €1,800.00');
    expect(el.renderRoot.querySelector('dl')).toBeNull();
  });
});
