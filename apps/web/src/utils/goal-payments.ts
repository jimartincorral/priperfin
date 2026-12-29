import type { GoalFollows, PaidGoal, SavingsGoal } from '../api/client';
import { i18n } from '../i18n/i18n';
import { formatDay, money } from './recurring';
import { titleOf } from './titles';

/** How goals that save for a payment read, wherever they are shown. */

const t = (key: string, params?: Record<string, string | number>) => i18n.t(`goal_payments.${key}`, params);
const cents = (amount: number) => Math.round(amount * 100);

export const tagText = (follows: Pick<GoalFollows, 'kind'>) => t(`tag_${follows.kind}`);
export const followsText = (follows: GoalFollows) => t(`follows_${follows.kind}`, { name: follows.name });

/** Where to look at what it follows. */
export const followsLink = ({ kind, id }: GoalFollows) => (kind === 'loan' ? `loans?loan=${id}` : 'recurring');

export interface PaidQuestion {
  goalId: string;
  name: string;
  kind: GoalFollows['kind'];
  /** Null: the loan has ended, but which payment did it is not known. */
  payment: { id: string; day: string; amount: number; description: string; title?: string } | null;
  amount: number;
  saved: number;
}

/** What has to be asked about a goal; null: nothing. */
export function questionOf(goal: SavingsGoal): PaidQuestion | null {
  if (!goal.settled || !goal.follows) return null;
  return {
    goalId: goal.id,
    name: goal.name,
    kind: goal.follows.kind,
    payment: goal.payment,
    amount: goal.payment?.amount ?? Number(goal.targetAmount),
    saved: Number(goal.savedAmount),
  };
}

/** The question, and what each answer would do to the savings. */
export function askText(q: PaidQuestion, today: string): { title: string; detail: string } {
  const none = q.saved <= 0;
  const title = t(`question${none ? '_none' : ''}${q.payment ? '' : '_ended'}`, {
    name: q.name,
    amount: money(q.amount),
    date: q.payment ? formatDay(q.payment.day, today) : '',
  });
  if (none) return { title, detail: q.payment ? titleOf(q.payment) : '' };
  const used = Math.min(cents(q.saved), cents(q.amount));
  const left = cents(q.saved) - used;
  return {
    title,
    detail: [
      q.payment?.description && `${titleOf(q.payment)}.`,
      t('saved', { saved: money(q.saved) }),
      t(`yes_${left ? 'left_' : ''}${q.kind}`, { used: money(used / 100), left: money(left / 100) }),
      t(`no_${q.kind}`),
    ].filter(Boolean).join(' '),
  };
}

/** "Paid on 18 Mar, €200.00 from its savings" */
export function paidText(paid: PaidGoal, today: string): string {
  const how = paid.fromSavings <= 0
    ? t('paid_other')
    : cents(paid.fromSavings) >= cents(paid.amount)
      ? t('paid_all')
      : t('paid_part', { amount: money(paid.fromSavings) });
  return `${t('paid_line', { date: formatDay(paid.paidOn, today) })}, ${how}`;
}
