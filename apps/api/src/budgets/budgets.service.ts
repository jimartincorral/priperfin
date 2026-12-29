import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { Paid, spendingOf } from '../loans/spending';
import { PrismaService } from '../prisma/prisma.service';
import { ReportsService } from '../reports/reports.service';
import { GetReportsDto } from '../reports/dto/get-reports.dto';
import { utcMonthRange } from '../transactions/date-ranges';
import {
  averageFigures,
  BudgetFigures,
  BudgetState,
  changeBudget,
  Month,
  monthFigures,
  monthOf,
  monthSpan,
  restartRollover,
  round2,
  spendNeededFrom,
  SpentIn,
  stateAt,
  TimelineEntry,
  toMonth,
  yearFigures,
} from './budget-engine';
import {
  BUDGET_SELECT,
  budgetInMonth,
  fromTimeline,
  toTimeline,
} from './budget-records';
import { SetBudgetDto } from './budgets.dto';

export interface BudgetItem extends BudgetFigures {
  id: string;
  name: string;
  icon: string;
  color: string | null;
  parentId: string | null;
  /** What of `spent` was exceptional. It counts all the same. */
  exceptional: number;
}

export interface BudgetReport {
  /**
   * What the figures compare: one month, one calendar year, a typical month of
   * the period (`average`), or nothing (`none`) for a period a budget cannot be
   * scaled to.
   */
  kind: 'month' | 'year' | 'average' | 'none';
  /** Months in the period, to set `budgetedMonths` against. */
  months: number;
  items: BudgetItem[];
  /**
   * All budgets together. A subcategory inside a budgeted group is already
   * counted by the group, and in a month yearly budgets are left out of the
   * sums because they are not that month's money.
   */
  totals: {
    available: number;
    spent: number;
    remaining: number;
    overCount: number;
  };
}

/** One category with its budgets, and what was spent in it and below it. */
export interface BudgetFacts {
  categoryId: string;
  parentId: string | null;
  timeline: TimelineEntry[];
  /** Without what was exceptional, which says nothing about a usual month. */
  spentIn: SpentIn;
}

/** Net spend per category and month. */
type SpendMap = Map<string, Map<Month, number>>;

@Injectable()
export class BudgetsService {
  constructor(
    private prisma: PrismaService,
    private reports: ReportsService,
  ) {}

  /**
   * Every budget in the period of a report, measured against what was spent.
   * The one place this is worked out: Expenses, Reports, Categories and Home
   * Assistant all show these figures.
   */
  async getReport(
    query: GetReportsDto,
    profileId: string,
  ): Promise<BudgetReport> {
    const now = new Date();
    const mode = query.filterMode ?? 'month';
    const year = query.year ?? now.getUTCFullYear();

    if (mode === 'month') {
      const month = toMonth(year, query.month ?? now.getUTCMonth() + 1);
      return this.build(profileId, 'month', [month], query.accountId);
    }
    if (query.averageMonthly) {
      const { first, months } = await this.reports.getPeriodSpan(
        query,
        profileId,
      );
      const span = monthSpan(monthOf(first), months);
      return this.build(profileId, 'average', span, query.accountId);
    }
    if (mode === 'year') {
      const span = monthSpan(toMonth(year, 1), 12);
      return this.build(profileId, 'year', span, query.accountId);
    }
    return {
      kind: 'none',
      months: 0,
      items: [],
      totals: { available: 0, spent: 0, remaining: 0, overCount: 0 },
    };
  }

  private async build(
    profileId: string,
    kind: 'month' | 'year' | 'average',
    span: Month[],
    accountId?: string,
  ): Promise<BudgetReport> {
    const first = span[0];
    const last = span[span.length - 1];

    const categories = await this.prisma.category.findMany({
      where: { profileId, type: 'EXPENSE' },
      select: {
        id: true,
        name: true,
        icon: true,
        color: true,
        parentId: true,
        ...BUDGET_SELECT,
      },
      orderBy: { name: 'asc' },
    });
    const childrenOf = new Map<string, string[]>();
    for (const c of categories) {
      if (!c.parentId) continue;
      childrenOf.set(c.parentId, [...(childrenOf.get(c.parentId) ?? []), c.id]);
    }

    const budgeted = categories
      .map((category) => ({ category, timeline: toTimeline(category) }))
      .filter(({ timeline }) =>
        span.some((month) => stateAt(timeline, month).amount !== null),
      );

    // Running balances and yearly budgets look further back than the period
    const neededFrom = budgeted.reduce((earliest, { timeline }) => {
      const from =
        kind === 'average' ? first : spendNeededFrom(timeline, first);
      return from < earliest ? from : earliest;
    }, first);
    const none: SpendMap = new Map();
    const { spent, carried, exceptional } =
      budgeted.length > 0
        ? await this.loadSpend(profileId, neededFrom, last, accountId)
        : { spent: none, carried: none, exceptional: none };

    const items: BudgetItem[] = [];
    for (const { category, timeline } of budgeted) {
      // A group is judged on its own spend plus its subcategories'
      const family = [category.id, ...(childrenOf.get(category.id) ?? [])];
      const figures = this.measure(
        kind,
        timeline,
        span,
        sumOver(spent, family),
        sumOver(carried, family),
      );
      if (!figures) continue;
      // Over the same months as what was spent
      const apart = exceptional.size
        ? this.measure(
            kind,
            timeline,
            span,
            sumOver(exceptional, family),
            () => 0,
          )!.spent
        : 0;
      const { id, name, icon, color, parentId } = category;
      items.push({
        id,
        name,
        icon,
        color,
        parentId,
        ...figures,
        exceptional: Math.min(apart, figures.spent),
      });
    }

    return {
      kind,
      months: span.length,
      items,
      totals: totalsOf(items, kind === 'month'),
    };
  }

  private measure(
    kind: 'month' | 'year' | 'average',
    timeline: TimelineEntry[],
    span: Month[],
    spentIn: SpentIn,
    carriedSpend: SpentIn,
  ): BudgetFigures | null {
    if (kind === 'month') {
      return monthFigures(timeline, span[0], spentIn, carriedSpend);
    }
    if (kind === 'year') {
      const year = Number(span[0].slice(0, 4));
      return yearFigures(timeline, year, spentIn, carriedSpend);
    }
    return averageFigures(timeline, span, spentIn);
  }

  /**
   * Net spend per expense category and month, by the rules of the category
   * report: transfers are left out, a split counts on each of its parts, and
   * money that comes back into an expense category offsets what was spent.
   *
   * `spent` follows the account filter. `carried` never does, because a budget
   * covers every account and so does what is left of it. `exceptional` is what
   * of `spent` the user marked as such.
   */
  private async loadSpend(
    profileId: string,
    from: Month,
    to: Month,
    accountId?: string,
  ): Promise<{ spent: SpendMap; carried: SpendMap; exceptional: SpendMap }> {
    const range = (month: Month) => {
      const [year, m] = month.split('-').map(Number);
      return utcMonthRange(year, m);
    };
    const transactions = await this.prisma.transaction.findMany({
      where: {
        profileId,
        isTransfer: false,
        date: { gte: range(from).gte, lt: range(to).lt },
        OR: [{ category: { type: 'EXPENSE' } }, { splits: { some: {} } }],
      },
      select: {
        date: true,
        amount: true,
        debtPart: true,
        accountId: true,
        categoryId: true,
        exceptional: true,
        splits: {
          select: { amount: true, categoryId: true, exceptional: true },
        },
      },
    });

    const carried: SpendMap = new Map();
    const spent: SpendMap = accountId ? new Map() : carried;
    const exceptional: SpendMap = new Map();
    const add = (
      map: SpendMap,
      month: Month,
      line: Paid & { categoryId: string | null },
    ) => {
      if (!line.categoryId) return;
      const months = map.get(line.categoryId) ?? new Map<Month, number>();
      months.set(month, (months.get(month) ?? 0) - spendingOf(line));
      map.set(line.categoryId, months);
    };
    for (const t of transactions) {
      const month = monthOf(t.date);
      for (const line of t.splits.length > 0 ? t.splits : [t]) {
        add(carried, month, line);
        const counted = !accountId || t.accountId === accountId;
        if (accountId && counted) add(spent, month, line);
        if (counted && line.exceptional) add(exceptional, month, line);
      }
    }
    return { spent, carried, exceptional };
  }

  /** Every expense category's budgets and usual spending over time. */
  async getFacts(
    profileId: string,
    from: Month,
    to: Month,
  ): Promise<BudgetFacts[]> {
    const [categories, { spent, exceptional }] = await Promise.all([
      this.prisma.category.findMany({
        where: { profileId, type: 'EXPENSE' },
        select: { id: true, parentId: true, ...BUDGET_SELECT },
      }),
      this.loadSpend(profileId, from, to),
    ]);
    return categories.map((category) => {
      const family = [
        category.id,
        ...categories
          .filter((c) => c.parentId === category.id)
          .map((c) => c.id),
      ];
      const all = sumOver(spent, family);
      const apart = sumOver(exceptional, family);
      return {
        categoryId: category.id,
        parentId: category.parentId,
        timeline: toTimeline(category),
        spentIn: (month) => round2(all(month) - apart(month)),
      };
    });
  }

  /** What each expense category was allowed in each of these months. */
  async getHistory(
    profileId: string,
    months: Month[],
  ): Promise<Map<string, BudgetState[]>> {
    const categories = await this.prisma.category.findMany({
      where: { profileId, type: 'EXPENSE' },
      select: { id: true, ...BUDGET_SELECT },
    });
    return new Map(
      categories.map((category) => {
        const timeline = toTimeline(category);
        return [category.id, months.map((month) => stateAt(timeline, month))];
      }),
    );
  }

  /** One category's budget as it stands in a month. */
  async getBudget(categoryId: string, month: Month, profileId: string) {
    const category = await this.prisma.category.findFirst({
      where: { id: categoryId, profileId },
      select: BUDGET_SELECT,
    });
    if (!category) throw new NotFoundException('Category not found');
    return budgetInMonth(category, month);
  }

  /** Changes a category's budget from a month on, or for all months. */
  async setBudget(categoryId: string, dto: SetBudgetDto, profileId: string) {
    return this.edit(categoryId, profileId, dto.month, (timeline) =>
      changeBudget(timeline, { ...dto, amount: dto.amount ?? null }),
    );
  }

  /** Starts a category's running balance again from zero. */
  async restart(categoryId: string, month: Month, profileId: string) {
    return this.edit(categoryId, profileId, month, (timeline) => {
      if (stateAt(timeline, month).rolloverFrom === null) {
        throw new BadRequestException('This budget does not roll over');
      }
      return restartRollover(timeline, month);
    });
  }

  private async edit(
    categoryId: string,
    profileId: string,
    month: Month,
    change: (timeline: TimelineEntry[]) => TimelineEntry[],
  ) {
    return this.prisma.$transaction(async (tx) => {
      const category = await tx.category.findFirst({
        where: { id: categoryId, profileId },
        select: { type: true, ...BUDGET_SELECT },
      });
      if (!category) throw new NotFoundException('Category not found');
      if (category.type !== 'EXPENSE') {
        throw new BadRequestException('Only expense categories have a budget');
      }

      const { latest, history } = fromTimeline(change(toTimeline(category)));
      await tx.categoryBudgetHistory.deleteMany({ where: { categoryId } });
      const updated = await tx.category.update({
        where: { id: categoryId },
        data: { ...latest, budgetHistory: { create: history } },
        select: { id: true, ...BUDGET_SELECT },
      });
      return { id: updated.id, ...budgetInMonth(updated, month) };
    });
  }
}

/** One spend figure per month for several categories together. */
function sumOver(spend: SpendMap, ids: string[]): SpentIn {
  return (month) =>
    ids.reduce((sum, id) => sum + (spend.get(id)?.get(month) ?? 0), 0);
}

function totalsOf(
  items: BudgetItem[],
  monthlyOnly: boolean,
): BudgetReport['totals'] {
  const summed = items.filter((i) => !monthlyOnly || i.period === 'MONTHLY');
  const ids = new Set(summed.map((i) => i.id));
  let available = 0;
  let spent = 0;
  let remaining = 0;
  for (const item of summed) {
    if (item.parentId && ids.has(item.parentId)) continue;
    available += item.available;
    spent += item.spent;
    remaining += Math.max(0, item.remaining);
  }
  return {
    available: round2(available),
    spent: round2(spent),
    remaining: round2(remaining),
    overCount: items.filter((i) => i.over).length,
  };
}
