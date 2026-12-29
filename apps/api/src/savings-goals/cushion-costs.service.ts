import { Injectable } from '@nestjs/common';
import { addMonths, monthOf, type Month } from '../budgets/budget-engine';
import { LoansService } from '../loans/loans.service';
import { toCents } from '../monthly-balances/ledger';
import { PrismaService } from '../prisma/prisma.service';
import {
  averageUntil,
  COST_LEAST,
  COST_MONTHS,
  costMonths,
  type CostLine,
  monthlyCosts,
  type MonthlyCosts,
} from './cushion';

export interface EssentialCategory {
  id: string;
  name: string;
  icon: string;
  parentId: string | null;
  /** Only what is booked in it, not in its subcategories. */
  isEssential: boolean;
}

export interface CushionCosts extends MonthlyCosts {
  categoryList: EssentialCategory[];
  /** Whether the user said what is essential. */
  chosen: boolean;
  /** The first month in which a cost is known; null: nothing is recorded. */
  knownFrom: Month | null;
  /** Per month, in cents: what was spent and left out as exceptional. */
  exceptional: number[];
}

/** What a month costs, on average and in cents; null: it cannot be told. */
export interface MonthCost {
  all: number | null;
  essential: number | null;
}

/** What the safety cushion has to cover. How it counts is in cushion.ts. */
@Injectable()
export class CushionCostsService {
  constructor(
    private prisma: PrismaService,
    private loans: LoansService,
  ) {}

  /** What a month costs now. */
  async latest(profileId: string, now = new Date()): Promise<MonthCost> {
    return this.at(await this.load(profileId, now, COST_MONTHS));
  }

  /** The same, from costs that were loaded. */
  at(costs: CushionCosts, index = costs.months.length - 1): MonthCost {
    return {
      all: averageUntil(costs.all, index),
      essential: costs.chosen ? averageUntil(costs.essential, index) : null,
    };
  }

  /** Per complete month: all of them, or only the last `limit`. */
  async load(
    profileId: string,
    now = new Date(),
    limit?: number,
  ): Promise<CushionCosts> {
    const [first, categoryList, oneOff] = await Promise.all([
      this.prisma.transaction.findFirst({
        where: { profileId },
        orderBy: { date: 'asc' },
        select: { date: true },
      }),
      this.prisma.category.findMany({
        where: { profileId, type: 'EXPENSE' },
        orderBy: { name: 'asc' },
        select: {
          id: true,
          name: true,
          icon: true,
          parentId: true,
          isEssential: true,
        },
      }),
      this.loans.oneOffPayments(profileId),
    ]);
    const thisMonth = monthOf(now);
    const recorded = first && monthOf(first.date);
    const every = costMonths(recorded, thisMonth);
    const months = limit ? every.slice(-limit) : every;
    const rows = months.length
      ? await this.prisma.transaction.findMany({
          where: {
            profileId,
            isTransfer: false,
            date: {
              gte: new Date(`${months[0]}-01T00:00:00.000Z`),
              lt: new Date(`${thisMonth}-01T00:00:00.000Z`),
            },
          },
          select: {
            id: true,
            date: true,
            amount: true,
            loanId: true,
            exceptional: true,
            category: { select: { id: true, type: true } },
            splits: {
              select: {
                amount: true,
                exceptional: true,
                category: { select: { id: true, type: true } },
              },
            },
          },
        })
      : [];

    const exceptional = months.map(() => 0);
    const lines = rows.flatMap((row): CostLine[] => {
      if (oneOff.has(row.id)) return [];
      const month = monthOf(row.date);
      if (row.loanId) {
        const amount = row.amount.toNumber();
        return [{ month, categoryId: null, amount, loan: true }];
      }
      return (row.splits.length ? row.splits : [row]).flatMap((line) => {
        const { category } = line;
        const amount = line.amount.toNumber();
        // As in the reports: income and money for goals are no spending, and
        // money in without a category is income waiting for one
        if (category ? category.type !== 'EXPENSE' : amount > 0) return [];
        if (line.exceptional) {
          exceptional[months.indexOf(month)] -= toCents(amount);
          return [];
        }
        const categoryId = category?.id ?? null;
        return [{ month, categoryId, amount, loan: false }];
      });
    });

    const essential = new Set(
      categoryList.filter((c) => c.isEssential).map((c) => c.id),
    );
    return {
      ...monthlyCosts(lines, months, (id) => essential.has(id)),
      categoryList,
      chosen: essential.size > 0,
      knownFrom: recorded && addMonths(recorded, COST_LEAST + 1),
      exceptional,
    };
  }
}
