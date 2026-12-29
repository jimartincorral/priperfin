import { Injectable } from '@nestjs/common';
import {
  addMonths,
  monthOf,
  monthSpan,
  round2,
  type BudgetState,
  type Month,
} from '../budgets/budget-engine';
import { BudgetsService } from '../budgets/budgets.service';
import { PrismaService } from '../prisma/prisma.service';
import { ReportsService, UNCATEGORIZED } from '../reports/reports.service';

/** How far back it looks when no number of months is given. */
const EVERYTHING = 240;

export interface CategoryTrend {
  id: string;
  name: string;
  icon: string;
  color: string | null;
  parentId: string | null;
  /** Per month; a group's includes its subcategories. */
  spent: number[];
  /** What of it was exceptional, so that an average can leave it out. */
  exceptional: number[];
  /** The budget in each month, or null; missing with an account filter. */
  budgets: Array<{ amount: number; period: BudgetState['period'] } | null>;
}

@Injectable()
export class SpendingTrendsService {
  constructor(
    private prisma: PrismaService,
    private reports: ReportsService,
    private budgets: BudgetsService,
  ) {}

  /**
   * Spending per category and month, with the figures of the monthly report.
   * Starts with the first month anything is recorded in, so what came before
   * does not count as months without spending.
   */
  async spending(
    profileId: string,
    months = EVERYTHING,
    accountId?: string,
    now = new Date(),
  ) {
    const thisMonth = monthOf(now);
    const asked = addMonths(thisMonth, 1 - months);
    const { spent, exceptional, firstRecorded } =
      await this.reports.getMonthlySpending(
        profileId,
        new Date(`${asked}-01T00:00:00.000Z`),
        months,
        accountId,
      );
    const recorded: Month = firstRecorded ? monthOf(firstRecorded) : thisMonth;
    const first =
      recorded > thisMonth ? thisMonth : recorded > asked ? recorded : asked;
    const all = monthSpan(asked, months);
    const skipped = all.indexOf(first);
    const span = all.slice(skipped);

    const [categories, history] = await Promise.all([
      this.prisma.category.findMany({
        where: { profileId, type: 'EXPENSE' },
        orderBy: { name: 'asc' },
        select: {
          id: true,
          name: true,
          icon: true,
          color: true,
          parentId: true,
        },
      }),
      // A budget covers every account, so it says nothing about one of them
      accountId
        ? new Map<string, BudgetState[]>()
        : this.budgets.getHistory(profileId, span),
    ]);

    const none = new Array<number>(span.length).fill(0);
    const own = (id: string, from = spent) =>
      from.get(id)?.slice(skipped) ?? none;
    const add = (lists: number[][]) =>
      lists.reduce((sum, list) => sum.map((n, i) => round2(n + list[i])), none);

    const trends: CategoryTrend[] = categories.map((category) => {
      const family = [
        category.id,
        ...categories
          .filter((c) => c.parentId === category.id)
          .map((c) => c.id),
      ];
      return {
        ...category,
        spent: add(family.map((id) => own(id))),
        exceptional: add(family.map((id) => own(id, exceptional))),
        budgets: (history.get(category.id) ?? []).map(({ amount, period }) =>
          amount === null ? null : { amount, period },
        ),
      };
    });
    const everything = (from: Map<string, number[]>) =>
      add([...from.values()].map((list) => list.slice(skipped)));

    return {
      months: span,
      total: everything(spent),
      totalExceptional: everything(exceptional),
      uncategorized: own(UNCATEGORIZED),
      uncategorizedExceptional: own(UNCATEGORIZED, exceptional),
      categories: trends.filter(
        (t) => t.spent.some((n) => n > 0) || t.budgets.some(Boolean),
      ),
    };
  }
}
