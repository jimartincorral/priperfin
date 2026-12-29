import type { Cushion, CushionCategory, SavingsGoal } from '../api/client';
import { i18n } from '../i18n/i18n';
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

export interface EssentialRow {
  id: string;
  /** Null: what is booked in the group itself, next to its subcategories. */
  name: string | null;
  icon: string;
  monthly: number;
}

export interface EssentialGroup extends EssentialRow {
  name: string;
  /** What it consists of, dearest first. None: it is ticked as a whole. */
  rows: EssentialRow[];
  /** Everything a tick on the group says something about. */
  ids: string[];
}

/** What can be ticked: only what cost something, unless it is ticked already. */
export function essentialGroups(categories: CushionCategory[]): EssentialGroup[] {
  const rowOf = ({ id, name, icon, own }: CushionCategory): EssentialRow => ({ id, name, icon, monthly: own });
  return categories
    .filter((c) => !c.parentId)
    .flatMap((group): EssentialGroup[] => {
      const members = categories.filter((c) => c.parentId === group.id);
      const rows = members.filter((c) => c.own > 0 || c.isEssential).map(rowOf);
      if (!rows.length && !(group.own > 0 || group.isEssential)) return [];
      if (rows.length && group.own > 0) rows.push({ ...rowOf(group), name: null });
      return [{
        ...rowOf(group),
        name: group.name,
        monthly: group.monthly,
        rows: rows.sort((a, b) => b.monthly - a.monthly),
        ids: [group.id, ...members.map((c) => c.id)],
      }];
    })
    .sort((a, b) => b.monthly - a.monthly);
}

/** Whether all of a group is ticked, some of it or nothing. */
export function groupTicked({ id, rows }: EssentialGroup, chosen: ReadonlySet<string>): 'all' | 'some' | 'none' {
  if (!rows.length) return chosen.has(id) ? 'all' : 'none';
  const ticked = rows.filter((r) => chosen.has(r.id)).length;
  return ticked === rows.length ? 'all' : ticked ? 'some' : 'none';
}

/**
 * Ticks or unticks a group, or one row of it. What is not listed, because it
 * cost nothing so far, is ticked only when all of the group is.
 */
export function tickEssential(group: EssentialGroup, chosen: ReadonlySet<string>, id: string | null, on: boolean): Set<string> {
  const next = new Set(chosen);
  const set = (ids: string[], value: boolean) => ids.forEach((i) => (value ? next.add(i) : next.delete(i)));
  if (id === null) {
    set(group.ids, on);
    return next;
  }
  set([id], on);
  const listed = new Set(group.rows.map((r) => r.id));
  set(group.ids.filter((i) => !listed.has(i)), groupTicked(group, next) === 'all');
  return next;
}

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
