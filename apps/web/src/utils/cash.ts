import type { CashFound, CashHabit, CashLot, CashPart, CashWallet } from '../api/client';
import { i18n } from '../i18n/i18n';
import { daysBetween, money, todayHere } from './recurring';
import { titleOf } from './titles';

/** Cash: what the forms work out, and how it reads. Pure but for the wallet
 * that was used last, which each phone keeps for itself. */

const t = (key: string, params?: Record<string, string | number>) => i18n.t(`cash.${key}`, params);

/** `key_one` for one, `key` for any other number. */
export const countText = (key: string, count: number, params: Record<string, string | number> = {}) =>
  t(count === 1 ? `${key}_one` : key, { count, ...params });

export const toCents = (value: number | string) => Math.round((Number(value) || 0) * 100);
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

// ---- What is not explained ----

/** Of the lots since a day, or of all of them. */
export const notExplained = (lots: CashLot[], since = '') =>
  sum(lots.filter((l) => l.day >= since).map((l) => toCents(l.left))) / 100;

export function daysAgo(days: number, today = todayHere()): string {
  return new Date(Date.parse(`${today}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
}

/** Older than this is out of the way, once there are a few newer ones. */
const RECENT_DAYS = 62;
const ALWAYS = 3;

export function foldLots(lots: CashLot[], today = todayHere()): { recent: CashLot[]; older: CashLot[] } {
  const recent = lots.filter((l, i) => i < ALWAYS || daysBetween(l.day, today) <= RECENT_DAYS);
  // One more line takes less room than saying that there is one
  if (lots.length - recent.length <= 1) return { recent: lots, older: [] };
  return { recent, older: lots.slice(recent.length) };
}

export const lotName = (lot: CashLot) => (lot.kind === 'COUNT' ? t('lot_count') : titleOf(lot) || t('lot_withdrawal'));

// ---- Saying what it went on ----

/** A row of the form, as typed. */
export interface PartRow {
  amount: string;
  categoryId: string;
  description: string;
}

export const emptyRow = (amount = ''): PartRow => ({ amount, categoryId: '', description: '' });

const typed = (cents: number) => (cents % 100 ? (cents / 100).toFixed(2) : String(cents / 100));

/** What was usual, as rows: in the same proportions when there is less now. */
export function sameAsLast(last: CashHabit[], left: number): PartRow[] {
  const parts = last.map((h) => ({ ...h, cents: toCents(h.amount) }));
  const total = sum(parts.map((p) => p.cents));
  const room = toCents(left);
  if (total > room) {
    let given = 0;
    parts.forEach((p, i) => {
      p.cents = i === parts.length - 1 ? room - given : Math.floor((p.cents * room) / total);
      given += p.cents;
    });
  }
  return parts
    .filter((p) => p.cents > 0)
    .map((p) => ({ amount: typed(p.cents), categoryId: p.categoryId ?? '', description: p.description }));
}

/** What is left once these are taken off; below zero is too much. */
export const restOf = (rows: PartRow[], left: number) =>
  (toCents(left) - sum(rows.map((r) => Math.max(0, toCents(r.amount))))) / 100;

/** The rows to send, or null while one is not finished. */
export function partsOf(rows: PartRow[], left: number): CashPart[] | null {
  const used = rows.filter((r) => r.amount !== '' || r.categoryId || r.description.trim());
  if (!used.length || restOf(used, left) < 0) return null;
  if (used.some((r) => toCents(r.amount) <= 0 || !r.categoryId)) return null;
  return used.map((r) => ({
    amount: toCents(r.amount) / 100,
    categoryId: r.categoryId,
    ...(r.description.trim() ? { description: r.description.trim() } : {}),
  }));
}

export function restText(rest: number): string {
  if (rest < 0) return t('rest_over', { amount: money(-rest) });
  return rest ? t('rest', { amount: money(rest) }) : t('rest_none');
}

// ---- Categories to choose from ----

export interface CashCategory {
  id: string;
  name: string;
  icon?: string | null;
  type?: string;
  parentId?: string | null;
}

/** Of expenses, each group followed by its own. */
export function categoryChoices(categories: CashCategory[]): { id: string; label: string }[] {
  const list = categories
    .filter((c) => c.type === 'EXPENSE' || !c.type)
    .sort((a, b) => a.name.localeCompare(b.name));
  const known = new Set(list.map((c) => c.id));
  const label = (c: CashCategory) => [c.icon, c.name].filter(Boolean).join(' ');
  return list
    .filter((c) => !c.parentId || !known.has(c.parentId))
    .flatMap((c) => [
      { id: c.id, label: label(c) },
      ...list.filter((s) => s.parentId === c.id).map((s) => ({ id: s.id, label: `\u2003${label(s)}` })),
    ]);
}

export const categoryName = (categories: CashCategory[], id: string | null) =>
  categories.find((c) => c.id === id)?.name ?? i18n.t('common.uncategorized');

export const categoryIcon = (categories: CashCategory[], id: string | null) =>
  categories.find((c) => c.id === id)?.icon || '💶';

// ---- A new wallet ----

export type Since = 'month' | 'quarter' | 'year' | 'all';
export const SINCE: Since[] = ['month', 'quarter', 'year', 'all'];

/** The first day whose withdrawals go in. Everything: before any of them. */
export function sinceDay(since: Since, today = todayHere()): string {
  if (since === 'all') return '2000-01-01';
  const [year, month] = today.split('-').map(Number);
  const back = { month: 0, quarter: 2, year: 11 }[since];
  return new Date(Date.UTC(year, month - 1 - back, 1)).toISOString().slice(0, 10);
}

/** "8 withdrawals · €620.00", of one account since a day. */
export function foundText(found: CashFound | undefined, since = ''): string {
  const list = found?.withdrawals.filter((w) => w.day >= since) ?? [];
  if (!list.length) return t('account_none');
  return countText('account_found', list.length, { amount: money(sum(list.map((w) => toCents(w.amount))) / 100) });
}

// ---- The wallet that was used last ----

const LAST = 'priperfin_cash_wallet';

/** Each phone is mostly used by one person, who has one wallet. */
export function lastWallet(wallets: CashWallet[]): CashWallet | undefined {
  const id = localStorage.getItem(LAST);
  return wallets.find((w) => w.id === id) ?? wallets[0];
}

export const rememberWallet = (id: string) => localStorage.setItem(LAST, id);

// ---- On Expenses ----

export const TEASER_DAYS = 31;

export interface CashRow {
  accountId?: string | null;
  isTransfer?: boolean;
  /** `left:<lot>`: not explained yet. `extra:<id>`: paid, but never taken out. */
  cashKey?: string | null;
}

export const accountIcon = (a: { type?: string; isWallet?: boolean }) => (a.isWallet ? '👛' : a.type === 'CREDIT' ? '💳' : '🏦');

/** What PriPerFin keeps itself in a wallet: the lot it is about. */
export const lotOf = (row: CashRow) => (row.cashKey?.startsWith('left:') ? row.cashKey.slice(5) : null);

export const lotLink = (lotId: string) => `cash?${new URLSearchParams({ lot: lotId })}`;

/**
 * A withdrawal is there three times: out of the bank, into the wallet and as
 * what it went on. Next to all other accounts the middle one says nothing.
 */
export function withoutWalletSide<T extends CashRow>(rows: T[], accounts: { id: string; isWallet?: boolean }[]): T[] {
  const wallets = new Set(accounts.filter((a) => a.isWallet).map((a) => a.id));
  return wallets.size ? rows.filter((r) => !(r.isTransfer && r.accountId && wallets.has(r.accountId))) : rows;
}
