import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../i18n/i18n';

vi.mock('../api/client', () => ({ api: { get: vi.fn() }, bankSyncApi: {}, bankCheckApi: {} }));

const check = (accountId: string, state: string, difference: number) => ({ accountId, balance: { state, difference } });

/** What the strip says about the bank, with these accounts and checks. */
async function difference(checks: object[], selected = '') {
  await import('./view-expenses');
  const el = document.createElement('view-expenses') as any;
  el.accounts = ['a', 'b', 'c'].map((id) => ({ id, name: id, type: 'DEBIT', bankAccountUid: `uid-${id}` }));
  el.selectedAccountId = selected;
  el.currency = 'EUR';
  el.bankChecks = checks;
  return el.bankDifference;
}

describe('the bank difference on the Expenses screen', () => {
  beforeEach(() => i18n.setLocale('en'));
  afterEach(() => i18n.setLocale('en'));

  it('is empty while the accounts match, or the difference is not sure or was left', async () => {
    expect(await difference([check('a', 'MATCH', 0), check('b', 'CHECKING', 5), check('c', 'IGNORED', 9)])).toBe('');
  });

  it('gives the amount for one account', async () => {
    expect(await difference([check('a', 'OFF', -45.1), check('b', 'MATCH', 0)])).toBe('Off by €45.10');
  });

  it('counts several instead of adding their differences up', async () => {
    const checks = [check('a', 'OFF', -45.1), check('b', 'OFF', 5300), check('c', 'MATCH', 0)];
    expect(await difference(checks)).toBe('2 accounts do not match');
    expect(await difference(checks, 'b')).toBe('Off by €5,300.00');
    expect(await difference(checks, 'c')).toBe('');
  });
});
