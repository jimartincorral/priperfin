import { Injectable, NotFoundException } from '@nestjs/common';
import type { Month } from '../budgets/budget-engine';
import { dayOf } from '../investments/payments';
import { fromCents, toCents, type Day } from '../monthly-balances/ledger';
import { PrismaService } from '../prisma/prisma.service';
import { NetWorthService } from '../trends/net-worth.service';
import { averageUntil, COST_MONTHS, monthsCovered } from './cushion';
import {
  type CushionCosts,
  CushionCostsService,
} from './cushion-costs.service';
import { SavingsPot, SavingsPotService } from './savings-pot.service';

export interface CushionPoint {
  /** The end of a month, or today. */
  day: Day;
  savings: number;
  /** The months it covered, with what a month cost until then. */
  all: number | null;
  essential: number | null;
}

export interface CushionCategory {
  id: string;
  name: string;
  icon: string;
  parentId: string | null;
  /** Only what is booked in it, not in its subcategories. */
  isEssential: boolean;
  /** What is booked in it, on average. */
  own: number;
  /** The same with its subcategories. */
  monthly: number;
}

export interface Cushion {
  source: SavingsPot['source'];
  savings: number;
  /** What a month costs; null: it cannot be told yet, or nobody chose. */
  monthly: { all: number | null; essential: number | null };
  /** The complete months that comes from. */
  from: Month | null;
  to: Month | null;
  /** The first month in which it is known; null: nothing is recorded. */
  knownFrom: Month | null;
  /** Oldest first, today last. Only today for savings that are typed in. */
  points: CushionPoint[];
  /** For saying what is essential. */
  categories: CushionCategory[];
  /** What the loans cost per month: always essential. */
  loans: number;
  /** Spent in the months from `from` to `to`, and left out as exceptional. */
  exceptional: number;
  goal: { id: string; months: number; essential: boolean } | null;
}

/**
 * How long the savings the goals follow would last if no more money came in,
 * living as now and with only the essentials, and how that changed. All of the
 * savings count, also what is meant for other goals.
 */
@Injectable()
export class CushionService {
  constructor(
    private prisma: PrismaService,
    private pot: SavingsPotService,
    private netWorth: NetWorthService,
    private costs: CushionCostsService,
  ) {}

  async get(profileId: string, now = new Date()): Promise<Cushion> {
    const [pot, costs, goal] = await Promise.all([
      this.pot.get(profileId, now),
      this.costs.load(profileId, now),
      this.prisma.savingsGoal.findFirst({
        where: { profileId, paidOn: null, cushionMonths: { not: null } },
        select: { id: true, cushionMonths: true, cushionEssential: true },
      }),
    ]);
    const last = costs.months.length - 1;
    const cost = this.costs.at(costs);
    const known = cost.all !== null;
    const money = (cents: number | null) =>
      cents === null ? null : fromCents(cents);
    const average = (list: number[]) =>
      fromCents(averageUntil(list, last) ?? 0);
    const nothing = costs.months.map(() => 0);
    const own = (id: string) => costs.categories.get(id) ?? nothing;
    return {
      source: pot.source,
      savings: pot.total,
      monthly: { all: money(cost.all), essential: money(cost.essential) },
      from: known ? costs.months[Math.max(0, last + 1 - COST_MONTHS)] : null,
      to: known ? costs.months[last] : null,
      knownFrom: costs.knownFrom,
      points: known ? await this.points(profileId, pot, costs, now) : [],
      categories: costs.categoryList.map((category) => {
        const lists = [
          own(category.id),
          ...costs.categoryList
            .filter((c) => c.parentId === category.id)
            .map((c) => own(c.id)),
        ];
        return {
          ...category,
          own: average(own(category.id)),
          monthly: average(
            nothing.map((_, i) => lists.reduce((sum, l) => sum + l[i], 0)),
          ),
        };
      }),
      loans: average(costs.loans),
      exceptional: known
        ? fromCents(
            costs.exceptional
              .slice(-COST_MONTHS)
              .reduce((sum, cents) => sum + cents, 0),
          )
        : 0,
      goal: goal && {
        id: goal.id,
        months: goal.cushionMonths!,
        essential: goal.cushionEssential,
      },
    };
  }

  /** Says which categories are essential; the others are not. */
  async setEssentials(ids: string[], profileId: string) {
    const found = await this.prisma.category.count({
      where: { profileId, type: 'EXPENSE', id: { in: ids } },
    });
    if (found !== new Set(ids).size) {
      throw new NotFoundException('Category not found');
    }
    await this.prisma.$transaction([
      this.prisma.category.updateMany({
        where: { profileId, isEssential: true, id: { notIn: ids } },
        data: { isEssential: false },
      }),
      this.prisma.category.updateMany({
        where: { profileId, isEssential: false, id: { in: ids } },
        data: { isEssential: true },
      }),
    ]);
    return this.get(profileId);
  }

  private async points(
    profileId: string,
    pot: SavingsPot,
    costs: CushionCosts,
    now: Date,
  ): Promise<CushionPoint[]> {
    const today = dayOf(now);
    const last = costs.months.length - 1;
    const point = (day: Day, savings: number, i: number): CushionPoint => {
      const { all, essential } = this.costs.at(costs, i);
      const cents = toCents(savings);
      return {
        day,
        savings,
        all: monthsCovered(cents, all),
        essential: monthsCovered(cents, essential),
      };
    };
    // Only what the accounts held is known, never what was typed in before
    if (pot.source === 'typed') return [point(today, pot.total, last)];

    const counted = new Set(
      pot.options.filter((o) => o.counted).map((o) => o.id),
    );
    const { points, parts } = await this.netWorth.history(
      profileId,
      undefined,
      now,
    );
    const savings = parts.filter((p) => p.id && counted.has(p.id));
    return points.flatMap(({ day }, i): CushionPoint[] => {
      const isToday = i === points.length - 1;
      const at = isToday ? last : costs.months.indexOf(day.slice(0, 7));
      if (at < 0 || averageUntil(costs.all, at) === null) return [];
      const cents = savings.reduce((sum, p) => sum + toCents(p.values[i]), 0);
      return [point(day, fromCents(cents), at)];
    });
  }
}
