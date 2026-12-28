import type { BankCheck, BankCheckCause } from '../api/client';
import { i18n } from '../i18n/i18n';
import { monthName } from './budgets';
import { formatDay, money } from './recurring';

/** How the bank check reads, shared by its screen and the Expenses one. */

const t = (key: string, params?: Record<string, string | number>) => i18n.t(`bank_check.${key}`, params);

const isCard = (c: BankCheck) => c.accountType === 'CREDIT';
/** Money with a minus only when there is one. */
export const plain = (value: number) => `${value < 0 ? '−' : ''}${money(value)}`;
/** A balance the way its account shows it: a card's is what is owed. */
export const balanceText = (c: BankCheck, value: number) => plain(isCard(c) ? -value : value);
/** With its sign: what a transaction did to the account. */
export const signed = (amount: number) => `${amount < 0 ? '−' : '+'}${money(amount)}`;

/** What PriPerFin has for the account, on the day of the bank's figure. */
export const ownBalance = (c: BankCheck) => (c.balance.bank ?? 0) - c.balance.difference;

/** Which way they differ, from the side of what the user sees here. */
export function differenceText(c: BankCheck): string {
  const amount = money(c.balance.difference);
  if (isCard(c)) return t(c.balance.difference < 0 ? 'owed_less' : 'owed_more', { amount });
  return t(c.balance.difference < 0 ? 'shows_more' : 'shows_less', { amount });
}

export interface Notice {
  /** `bad` needs doing something about; `warn` will. */
  tone: 'bad' | 'warn';
  text: string;
}

/** What is wrong with syncing the account, if anything. */
export function syncNotice(c: BankCheck, today: string): Notice | null {
  const { state, daysLeft, lastSyncedAt } = c.sync;
  const bank = c.bankName;
  switch (state) {
    case 'EXPIRED':
    case 'REVOKED':
      return { tone: 'bad', text: t(state === 'EXPIRED' ? 'expired' : 'revoked', { bank }) };
    case 'FAILED':
      return {
        tone: 'bad',
        text: lastSyncedAt
          ? t('failed_since', { bank, date: formatDay(lastSyncedAt.slice(0, 10), today) })
          : t('failed', { bank }),
      };
    case 'EXPIRING':
      return {
        tone: 'warn',
        text: daysLeft <= 1 ? t('expiring_one', { bank }) : t('expiring', { bank, days: daysLeft }),
      };
    default:
      return null;
  }
}

/**
 * The one line for the Expenses screen, or null when all is well. A bank that
 * stopped syncing counts once, however many accounts it has.
 */
export function headline(checks: BankCheck[], today: string): Notice | null {
  const notices = new Map<string, Notice>();
  for (const c of checks) {
    const notice = syncNotice(c, today);
    if (notice) notices.set(`${c.bankName} ${c.sync.state}`, notice);
  }
  for (const c of checks) {
    if (c.balance.state !== 'OFF') continue;
    notices.set(c.accountId, { tone: 'bad', text: `${c.accountName}: ${differenceText(c)}` });
  }
  const all = [...notices.values()];
  if (all.length < 2) return all[0] ?? null;
  return {
    tone: all.some((n) => n.tone === 'bad') ? 'bad' : 'warn',
    text: t('several', { n: all.length }),
  };
}

/** Since when they differ. */
export function sinceText(c: BankCheck, today: string): string {
  const { lastMatch, since, always } = c.balance;
  if (!since) return '';
  if (always) return t('never_matched');
  if (!lastMatch) return t('since', { since: formatDay(since, today) });
  return t('since_match', { match: formatDay(lastMatch, today), since: formatDay(since, today) });
}

export function causeText(cause: BankCheckCause, c: BankCheck): { title: string; body: string } {
  if (cause.kind === 'start') {
    const params = {
      current: plain(cause.current),
      corrected: plain(cause.corrected),
      month: cause.month ? monthName(cause.month) : '',
    };
    const unset = !cause.month && !cause.current;
    return {
      title: unset ? t('start_unset') : cause.month ? t('start_month', params) : t('start_wrong'),
      body: [t('start_body', params), c.balance.booked ? '' : t('start_available')].filter(Boolean).join(' '),
    };
  }
  const one = cause.transactions.length === 1;
  switch (cause.kind) {
    case 'duplicate':
      return { title: t('duplicate'), body: t('duplicate_body') };
    case 'by_hand':
      return { title: t(one ? 'by_hand_one' : 'by_hand'), body: t(one ? 'by_hand_one_body' : 'by_hand_body') };
    case 'elsewhere':
      return { title: t('elsewhere'), body: t('elsewhere_body') };
    case 'by_hand_other':
      return { title: t(one ? 'by_hand_one' : 'by_hand'), body: t('by_hand_other_body') };
  }
}

/** What to look for in the bank's own list when nothing explains it. */
export function searchText(c: BankCheck, today: string): string {
  const { difference, window } = c.balance;
  const amount = money(difference);
  const where = window
    ? t('look_between', { from: formatDay(window.from, today), to: formatDay(window.to, today) })
    : t('look_anywhere');
  return `${where} ${t(difference < 0 ? 'look_payment' : 'look_income', { amount })}`;
}

/** The Expenses screen on those days of that account. */
export function expensesLink(accountId: string | null, from: string, to: string): string {
  const params = new URLSearchParams({ mode: 'custom', startDate: from, endDate: to });
  if (accountId) params.set('accountId', accountId);
  return `./?${params}`;
}
