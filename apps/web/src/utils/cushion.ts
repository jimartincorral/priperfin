import type { Cushion, CushionCategory, SavingsGoal } from '../api/client';
import { i18n } from '../i18n/i18n';
import { tickGroups, type TickGroup } from './category-ticks';
import { followsLink, followsText, tagText } from './goal-payments';
import { monthName, whole } from './savings-pace';

/** How the safety cushion reads, in Reports and on its goal. */

const t = (key: string, params?: Record<string, string | number>) => i18n.t(`cushion.${key}`, params);
const cents = (amount: number) => Math.round(amount * 100);

/** "7.4 months"; a tenth says nothing any more from two years on. */
export function monthsText(months: number): string {
  if (months === 1) return t('month_one');
  return t('months', {
    count: (months < 24 ? months : Math.floor(months)).toLocaleString(i18n.getLocale(), { maximumFractionDigits: 1 }),
  });
}

/** What a goal of so many months needs; the same sum as on the server. */
export function goalAmount({ monthly }: Pick<Cushion, 'monthly'>, months: number, essential: boolean): number | null {
  const cost = essential ? monthly.essential : monthly.all;
  return cost === null || !(months > 0) ? null : Math.ceil((cents(cost) * months) / 100);
}

/** Where the figures come from. */
export function basisText({ savings, from, to }: Pick<Cushion, 'savings' | 'from' | 'to'>): string {
  return t('basis', {
    savings: whole(Math.floor(savings)),
    from: monthName(from!, 'long', from!.slice(0, 4) !== to!.slice(0, 4)),
    to: monthName(to!),
  });
}

export function goalText(cushion: Cushion): string | null {
  const { goal } = cushion;
  if (!goal) return null;
  const amount = goalAmount(cushion, goal.months, goal.essential);
  if (amount === null) return null;
  return t(goal.essential ? 'goal_essential' : 'goal_all', { months: monthsText(goal.months), amount: whole(amount) });
}

/** What can be ticked as essential. */
export const essentialGroups = (categories: CushionCategory[]): TickGroup[] =>
  tickGroups(categories.map((c) => ({ ...c, ticked: c.isEssential })));

/** What the ticked ones cost per month, with the loans. */
export function essentialCost(categories: CushionCategory[], chosen: ReadonlySet<string>, loans: number): number {
  return categories.reduce((sum, c) => sum + (chosen.has(c.id) ? cents(c.own) : 0), cents(loans)) / 100;
}

export interface GoalSource {
  tag: string;
  text: string;
  link: string;
  open: string;
  /** What happens to it when it stops following. */
  unfollowed: string;
}

/** What sets a goal's amount: a payment or the safety cushion. Null: the user does. */
export function goalSource(goal: Partial<Pick<SavingsGoal, 'follows' | 'cushionMonths' | 'cushionEssential'>>): GoalSource | null {
  if (goal.follows) {
    return {
      tag: tagText(goal.follows),
      text: followsText(goal.follows),
      link: followsLink(goal.follows),
      open: i18n.t(`goal_payments.open_${goal.follows.kind}`),
      unfollowed: i18n.t('goal_payments.unfollowed'),
    };
  }
  if (!goal.cushionMonths) return null;
  const months = monthsText(goal.cushionMonths);
  return {
    tag: t('tag', { months }),
    text: t(goal.cushionEssential ? 'follows_essential' : 'follows_all', { months }),
    link: 'reports?view=time',
    open: t('open_report'),
    unfollowed: t('unfollowed'),
  };
}
