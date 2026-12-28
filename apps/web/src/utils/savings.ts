import type { GoalShare, SavingsPot } from '../api/client';
import { i18n } from '../i18n/i18n';
import { formatDay, money } from './recurring';

/** How the savings the goals are filled from read, and what is typed about them. */

const t = (key: string, params?: Record<string, string | number>) => i18n.t(`savings.${key}`, params);
const cents = (amount: number) => Math.round(amount * 100);

/** Whether the goals hold more than the accounts they are filled from. */
export const missingSavings = (pot: Pick<SavingsPot, 'source' | 'unassigned'> | null) =>
  pot?.source === 'followed' && pot.unassigned < 0 ? -pot.unassigned : 0;

/** "Savings", "2 accounts" or "3 accounts and investments". */
export function sourcesText(pot: Pick<SavingsPot, 'options'>): string {
  const counted = pot.options.filter((o) => o.counted);
  if (counted.length === 1) return counted[0].name;
  const kinds = new Set(counted.map((o) => o.kind));
  return t(kinds.size > 1 ? 'sources_both' : kinds.has('account') ? 'sources_accounts' : 'sources_investments', {
    count: counted.length,
  });
}

/** The amounts as typed; what was not touched is as suggested. */
export function typedShares(shares: GoalShare[], typed: Record<string, string>) {
  return shares.map((share) => {
    const text = typed[share.goalId];
    const amount = text === undefined ? share.amount : cents(Number(text)) / 100;
    return { goalId: share.goalId, amount: Number.isFinite(amount) ? amount : NaN };
  });
}

/** What is left of the savings after them; below zero when it is too much. */
export function leftAfter(available: number, amounts: { amount: number }[]): number {
  return (cents(available) - amounts.reduce((sum, a) => sum + cents(a.amount || 0), 0)) / 100;
}

/** Whether they can be handed out: something, nothing negative, not too much. */
export const canDivide = (available: number, amounts: { amount: number }[]) =>
  amounts.every((a) => a.amount >= 0) &&
  amounts.some((a) => a.amount > 0) &&
  leftAfter(available, amounts) >= 0;

/** "Has €400 of €1,000. By 1 Jun 2027." */
export function shareNote(share: GoalShare, today: string): string {
  const has = t('share_has', { saved: money(share.savedAmount), target: money(share.targetAmount) });
  return share.due ? `${has} ${t('share_due', { date: formatDay(share.due, today) })}` : has;
}

/** "€300 to Trip, €200 to Car" */
export const sharesText = (shares: Pick<GoalShare, 'name' | 'amount'>[]) =>
  shares
    .filter((s) => s.amount > 0)
    .map((s) => t('share_to', { amount: money(s.amount), goal: s.name }))
    .join(', ');
