import { Injectable } from '@nestjs/common';
import { Paid, spendingOf } from '../loans/spending';
import { SOURCE_SELECT } from '../payees/payee-names';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../generated/client';
import { GetTransactionsDto } from '../transactions/get-transactions.dto';
import { GetReportsDto } from './dto/get-reports.dto';

/** The category fields the cash-flow rules read off each loaded line. */
type CashFlowCategory = {
  name: string;
  type: string;
  parent: { name: string } | null;
} | null;

/** The category fields the reports read; keeps the per-row payload small. */
const REPORT_CATEGORY_SELECT = {
  id: true,
  name: true,
  type: true,
  parentId: true,
  parent: { select: { id: true, name: true } },
} as const;

const REPORT_COST_OBJECT_SELECT = {
  id: true,
  name: true,
  icon: true,
  color: true,
} as const;

/**
 * getMonthlyCashFlow's category key for money transferred out of the selected
 * accounts. Chosen so it cannot pass for a real category name; the web client
 * shows it translated.
 */
export const TRANSFERS_OUT = '__transfers_out__';

/**
 * getMonthlyCashFlow's category key for money put into savings goals (GOAL
 * categories). Shown translated by the web client, which also uses it to
 * know how much already goes to goals each month.
 */
export const GOAL_SAVINGS = '__goal_savings__';

/** The id spending without a category is reported under. */
export const UNCATEGORIZED = 'uncategorized';

@Injectable()
export class ReportsService {
  constructor(private prisma: PrismaService) {}

  async getCategoryBreakdown(query: GetReportsDto, profileId: string) {
    const { accountId } = query;
    const { startDate, endDate } = this.getDateRange(query);
    const divisor = await this.getAveragingDivisor(query, profileId);

    // Build where clause
    // Incoming amounts are fetched too, not just expenses: money that comes
    // back into an expense category (a refund or a reimbursement) offsets what
    // was spent there, so a 400 restaurant bill with a 100 reimbursement counts
    // as 300 spent.
    const where: any = { profileId, isTransfer: false };

    // Only add date filter if dates are provided (not all_time mode)
    if (startDate && endDate) {
      where.date = { gte: startDate, lt: endDate };
    }

    if (accountId) {
      where.accountId = accountId;
    }

    const transactions = await this.prisma.transaction.findMany({
      where,
      // Only what the aggregation reads. Hydrating full category rows (with
      // parents) for every transaction was ~3x slower on a 30k-row ledger.
      select: {
        amount: true,
        debtPart: true,
        category: { select: REPORT_CATEGORY_SELECT },
        splits: {
          select: {
            amount: true,
            category: { select: REPORT_CATEGORY_SELECT },
          },
        },
      },
    });

    // Group by category
    const categoryMap = new Map<
      string,
      {
        id: string;
        name: string;
        color: string;
        spent: number;
        icon: string;
        parentId?: string;
        familyId?: string;
        familyName?: string;
      }
    >();

    // Initialize with ALL Expense categories
    const categories = await this.prisma.category.findMany({
      where: { type: 'EXPENSE', profileId },
      orderBy: { name: 'asc' },
    });

    // Create a lookup for categories to find parent names
    const catLookup = new Map<string, { name: string; icon: string }>();
    categories.forEach((c) =>
      catLookup.set(c.id, { name: c.name, icon: c.icon }),
    );

    // 1. Group by Family (Parent ID or Self ID if top-level)
    const familyMap = new Map<string, string[]>(); // familyId -> list of categoryIds

    categories.forEach((c) => {
      const familyId = c.parentId || c.id;
      if (!familyMap.has(familyId)) {
        familyMap.set(familyId, []);
      }
      familyMap.get(familyId)?.push(c.id);
    });

    // 2. Assign Base Colors to Families
    const palette = [
      '#22c55e', // Green
      '#3b82f6', // Blue
      '#eab308', // Yellow
      '#ef4444', // Red
      '#a855f7', // Purple
      '#f97316', // Orange
      '#ec4899', // Pink
      '#06b6d4', // Cyan
      '#8b5cf6', // Violet
      '#14b8a6', // Teal
    ];

    const familyBaseColors = new Map<string, string>();
    let colorIndex = 0;
    // Sort families to ensure consistent coloring across reloads
    const sortedFamilies = Array.from(familyMap.keys()).sort();

    sortedFamilies.forEach((fId) => {
      // Check if this family (parent category) has a saved color
      const parentCategory = categories.find((c) => c.id === fId);
      if (parentCategory && parentCategory.color) {
        // Use the saved color
        familyBaseColors.set(fId, parentCategory.color);
      } else {
        // Use palette color as fallback
        familyBaseColors.set(fId, palette[colorIndex % palette.length]);
        colorIndex++;
      }
    });

    // 3. Assign Colors to Categories
    categories.forEach((c) => {
      const familyId = c.parentId || c.id;
      const baseColor = familyBaseColors.get(familyId) || '#cccccc';

      // Resolve Family Name
      let familyName = c.name;
      if (c.parentId && catLookup.has(c.parentId)) {
        const parent = catLookup.get(c.parentId);
        if (parent) {
          familyName = `${parent.icon} ${parent.name}`;
        }
      } else if (!c.parentId) {
        familyName = `${c.icon} ${c.name}`;
      }

      // Use saved color if available, otherwise calculate shade
      let finalColor = c.color || baseColor;

      // If no saved color, calculate variation based on position in family
      if (!c.color) {
        const siblings = familyMap.get(familyId) || [];

        if (siblings.length > 1) {
          // If there are multiple items in this family, vary the shade
          const index = siblings.indexOf(c.id);
          const variance = (index * 15) % 60;
          finalColor = this.adjustBrightness(baseColor, variance - 10);
        }
      }

      categoryMap.set(c.id, {
        id: c.id, // Include ID for navigation
        name: c.name,
        color: finalColor,
        icon: c.icon,
        spent: 0,
        parentId: c.parentId || undefined, // Include parent relationship
        familyId: familyId, // Used for sorting
        familyName: familyName, // For grouping
      });
    });

    // Add Uncategorized bucket
    categoryMap.set('uncategorized', {
      id: 'uncategorized', // Include ID for navigation
      name: 'Uncategorized',
      color: '#94a3b8',
      icon: '?',
      spent: 0,
      parentId: undefined,
      familyId: 'zzzzzz', // Ensure it's last
      familyName: 'Uncategorized',
    });

    // Aggregate. Outgoing amounts add to what was spent; incoming amounts that
    // land on an expense category are refunds and net against it.
    const applyLine = (
      amount: number,
      category?: { id: string; type: string } | null,
    ) => {
      // Lines on INCOME or GOAL categories are never spending: a negative
      // amount on an income category is an income reversal, and an outflow to
      // a goal category is a savings contribution. `aggregateCashFlow`
      // applies the same rule, so all agree on what counts as an expense.
      if (category && category.type !== 'EXPENSE') return;

      // `categoryMap` only holds this profile's expense categories (plus the
      // uncategorized bucket), so a hit here means "this is an expense category"
      const known =
        category && categoryMap.has(category.id) ? category.id : null;

      if (amount > 0) {
        // Only refunds inside an expense category belong in an expense report.
        // Real income, and any inflow without a category, is left out.
        if (known) {
          const current = categoryMap.get(known);
          if (current) current.spent -= amount;
        }
        return;
      }

      const current = categoryMap.get(known ?? 'uncategorized');
      if (current) current.spent += Math.abs(amount);
    };

    transactions.forEach((t) => {
      // If transaction has splits, aggregate each split separately
      if (t.splits && t.splits.length > 0) {
        t.splits.forEach((split) =>
          applyLine(split.amount.toNumber(), split.category),
        );
      } else {
        // No splits, use parent transaction category
        applyLine(spendingOf(t), t.category);
      }
    });

    // Sort by Family ID, then by Name
    // Refunds can exceed the spend they offset, so clamp at zero rather than
    // hand the charts a negative slice.
    return Array.from(categoryMap.values())
      .map((c) => ({
        ...c,
        spent: this.average(Math.max(0, c.spent), divisor),
      }))
      .filter((c) => c.spent > 0)
      .sort((a, b) => {
        const famA = a.familyId || '';
        const famB = b.familyId || '';
        if (famA < famB) return -1;
        if (famA > famB) return 1;
        return a.name.localeCompare(b.name);
      });
  }

  private adjustBrightness(col: string, amt: number) {
    col = col.replace(/^#/, '');
    if (col.length === 3)
      col = col[0] + col[0] + col[1] + col[1] + col[2] + col[2];

    let r = parseInt(col.substring(0, 2), 16);
    let g = parseInt(col.substring(2, 4), 16);
    let b = parseInt(col.substring(4, 6), 16);

    r = Math.max(0, Math.min(255, r + amt));
    g = Math.max(0, Math.min(255, g + amt));
    b = Math.max(0, Math.min(255, b + amt));

    const toHex = (c: number) => {
      const hex = c.toString(16);
      return hex.length === 1 ? '0' + hex : hex;
    };

    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
  }

  /**
   * The cash-flow rules shared by the Home Assistant summary and the
   * Simulator. Transfers are excluded by the caller; outflows to GOAL
   * categories are savings, not expenses; a negative amount on an INCOME
   * category reduces income; a positive amount on an EXPENSE category is a
   * refund that nets against the category. Categories whose net is not
   * positive are dropped, and what they brought in is `netInflow`.
   */
  private aggregateCashFlow(
    transactions: Array<{
      amount: Prisma.Decimal;
      debtPart?: Prisma.Decimal | null;
      category: CashFlowCategory;
      splits: Array<{ amount: Prisma.Decimal; category: CashFlowCategory }>;
    }>,
    amountOf: (line: Paid) => number = spendingOf,
  ) {
    let totalIncome = 0;
    // Money on GOAL categories, kept apart for callers that must account for
    // every euro (the Simulator): out is skipped below and in counts as income.
    let goalOut = 0;
    let goalIn = 0;
    const expenseBySubcategory = new Map<string, Map<string, number>>();
    const expenseByCategory = new Map<string, number>();

    const applyLine = (amount: number, category?: CashFlowCategory) => {
      // An outflow to a goal category is a savings contribution, not an
      // expense, which is how the category breakdown treats it too.
      if (amount < 0 && category?.type === 'GOAL') {
        goalOut -= amount;
        return;
      }
      if (amount > 0 && category?.type === 'GOAL') goalIn += amount;

      // A negative amount on an income category is an income reversal (a
      // clawback, a bounced payment): it shrinks income rather than
      // counting as spending.
      if (amount < 0 && category?.type === 'INCOME') {
        totalIncome += amount;
        return;
      }

      // Money flowing back into an expense category is a refund, not income: it
      // shrinks that category's outflow instead of adding to income.
      if (amount > 0 && category?.type !== 'EXPENSE') {
        totalIncome += amount;
        return;
      }

      let targetName = 'Uncategorized';
      if (category) {
        targetName = category.parent ? category.parent.name : category.name;
      }
      // The same line, kept by subcategory under its parent, for callers that
      // look below the top level (the Simulator).
      if (category?.parent) {
        const subs = expenseBySubcategory.get(targetName) ?? new Map();
        subs.set(category.name, (subs.get(category.name) || 0) - amount);
        expenseBySubcategory.set(targetName, subs);
      }
      // Outgoing amounts are negative, so subtracting adds to the outflow and a
      // positive refund nets against it.
      expenseByCategory.set(
        targetName,
        (expenseByCategory.get(targetName) || 0) - amount,
      );
    };

    transactions.forEach((t) => {
      // If transaction has splits, process each split separately
      if (t.splits && t.splits.length > 0) {
        t.splits.forEach((split) => applyLine(amountOf(split), split.category));
      } else {
        // No splits, use parent transaction
        applyLine(amountOf(t), t.category);
      }
    });

    // A category refunded more than it was charged has no spending left, so
    // drop it. What came in beyond what went out is returned as `netInflow`,
    // for callers that must account for every euro (the Simulator).
    let netInflow = 0;
    expenseByCategory.forEach((val, target) => {
      if (val <= 0) {
        netInflow -= val;
        expenseByCategory.delete(target);
      }
    });

    return {
      totalIncome,
      expenseByCategory,
      netInflow,
      goalOut,
      goalIn,
      expenseBySubcategory,
    };
  }

  /**
   * Income, expenses and net for a date range, with the rules of
   * aggregateCashFlow. Used by the Home Assistant summary.
   */
  async getCashFlowTotals(
    profileId: string,
    range: { gte: Date; lt: Date },
  ): Promise<{ income: number; expenses: number; net: number }> {
    const transactions = await this.prisma.transaction.findMany({
      where: { profileId, isTransfer: false, date: range },
      select: {
        amount: true,
        debtPart: true,
        category: { select: REPORT_CATEGORY_SELECT },
        splits: {
          select: {
            amount: true,
            category: { select: REPORT_CATEGORY_SELECT },
          },
        },
      },
    });
    const { totalIncome, expenseByCategory } =
      this.aggregateCashFlow(transactions);
    let expenses = 0;
    expenseByCategory.forEach((val) => (expenses += val));
    const round = (n: number) => Math.round(n * 100) / 100;
    const income = round(totalIncome);
    const roundedExpenses = round(expenses);
    return {
      income,
      expenses: roundedExpenses,
      net: round(income - roundedExpenses),
    };
  }

  /**
   * Income, expenses and spend per top-level category for each calendar month
   * (UTC) from `from` (a month start) for `months` months, with exactly the
   * rules of getCashFlowTotals. Used by the Simulator to build its starting
   * point; months without transactions come back as zeros.
   *
   * With `accountIds`, only those accounts count. A transfer between two
   * counted accounts stays invisible, as usual, but one to or from an account
   * outside them (or to no recorded account at all) is real money in or out:
   * incoming counts as income and outgoing as spending under TRANSFERS_OUT.
   * `includeUnassigned` adds the transactions recorded without an account to
   * the selection (without a filter they always count).
   *
   * A loan payment counts whole, unlike in the reports: what paid off the debt
   * left the account all the same.
   *
   * What the user marked as exceptional is left out, because it says nothing
   * about the months to come; `exceptional` is what that was.
   */
  async getMonthlyCashFlow(
    profileId: string,
    from: Date,
    months: number,
    accountIds?: string[],
    includeUnassigned = false,
  ): Promise<
    Array<{
      month: string;
      income: number;
      expenses: number;
      categories: Record<string, number>;
      /** Parent category → subcategory → spend, for parents with subcategories. */
      subcategories: Record<string, Record<string, number>>;
      exceptional: { income: number; expenses: number };
    }>
  > {
    const keyOf = (d: Date) =>
      `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    const lt = new Date(
      Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + months, 1),
    );
    const accountFilter: Prisma.TransactionWhereInput | null = !accountIds
      ? null
      : includeUnassigned
        ? { OR: [{ accountId: { in: accountIds } }, { accountId: null }] }
        : { accountId: { in: accountIds } };
    const transactions = await this.prisma.transaction.findMany({
      where: {
        profileId,
        isTransfer: false,
        date: { gte: from, lt },
        ...(accountFilter ? { AND: [accountFilter] } : {}),
      },
      select: {
        date: true,
        amount: true,
        exceptional: true,
        category: { select: REPORT_CATEGORY_SELECT },
        splits: {
          select: {
            amount: true,
            exceptional: true,
            category: { select: REPORT_CATEGORY_SELECT },
          },
        },
      },
    });
    const leftOut = new Map<string, { income: number; expenses: number }>();
    const usual = transactions.flatMap(({ splits, ...t }) =>
      (splits.length ? splits : [t]).flatMap((line) => {
        if (!line.exceptional) return [{ ...line, date: t.date, splits: [] }];
        const key = keyOf(t.date);
        const sums = leftOut.get(key) ?? { income: 0, expenses: 0 };
        leftOut.set(key, sums);
        const amount = line.amount.toNumber();
        if (amount > 0) sums.income += amount;
        else sums.expenses -= amount;
        return [];
      }),
    );

    const buckets = new Map<string, typeof usual>();
    for (let i = 0; i < months; i++) {
      buckets.set(
        keyOf(
          new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + i, 1)),
        ),
        [],
      );
    }
    for (const t of usual) buckets.get(keyOf(t.date))?.push(t);

    // Transfers that cross the edge of what is counted are real money in or
    // out: with an account filter, those to or from an account outside it;
    // always, a transfer with no counterpart account (flagged as a transfer
    // on import, to an account that is not tracked here).
    const crossesEdge: Prisma.TransactionWhereInput = {
      OR: accountIds
        ? [
            { transferAccountId: null },
            { transferAccountId: { notIn: accountIds } },
          ]
        : [{ transferAccountId: null }],
    };
    const crossing = await this.prisma.transaction.findMany({
      where: {
        profileId,
        isTransfer: true,
        date: { gte: from, lt },
        ...(accountFilter
          ? { AND: [accountFilter, crossesEdge] }
          : crossesEdge),
      },
      select: { date: true, amount: true },
    });
    const transfersIn = new Map<string, number>();
    const transfersOut = new Map<string, number>();
    for (const t of crossing) {
      const amount = t.amount.toNumber();
      const into = amount > 0 ? transfersIn : transfersOut;
      const key = keyOf(t.date);
      into.set(key, (into.get(key) ?? 0) + Math.abs(amount));
    }

    const round = (n: number) => Math.round(n * 100) / 100;
    return Array.from(buckets, ([month, rows]) => {
      // Money in on an expense category beyond what it spent (reimbursements,
      // payments received and booked to an expense category) is still money
      // in: the Simulator counts it as income rather than losing it.
      const {
        totalIncome,
        expenseByCategory,
        netInflow,
        goalOut,
        goalIn,
        expenseBySubcategory,
      } = this.aggregateCashFlow(rows, (line) => line.amount.toNumber());
      const out = transfersOut.get(month) ?? 0;
      if (out > 0) expenseByCategory.set(TRANSFERS_OUT, out);
      // Savings-goal money is real money moving: net it (a move between two
      // goal-categorised legs cancels out) and book what left as its own
      // line. The reports leave it out as "savings"; a balance cannot.
      const goalNet = goalOut - goalIn;
      if (goalNet > 0) expenseByCategory.set(GOAL_SAVINGS, goalNet);
      const categories: Record<string, number> = {};
      let expenses = 0;
      expenseByCategory.forEach((val, name) => {
        categories[name] = round(val);
        expenses += val;
      });
      // Spending per subcategory, for the parents that have spending left;
      // a subcategory refunded more than it cost has nothing to show.
      const subcategories: Record<string, Record<string, number>> = {};
      expenseBySubcategory.forEach((subs, parent) => {
        if (!(parent in categories)) return;
        subs.forEach((val, name) => {
          if (val <= 0) return;
          (subcategories[parent] ??= {})[name] = round(val);
        });
      });
      return {
        month,
        income: round(
          totalIncome -
            goalIn +
            Math.max(0, -goalNet) +
            netInflow +
            (transfersIn.get(month) ?? 0),
        ),
        expenses: round(expenses),
        categories,
        subcategories,
        exceptional: {
          income: round(leftOut.get(month)?.income ?? 0),
          expenses: round(leftOut.get(month)?.expenses ?? 0),
        },
      };
    });
  }

  /**
   * What each expense category took in each calendar month (UTC), by the rules
   * of getCategoryBreakdown, so a month here is the same figure as in the
   * report of that month: refunds are taken off, never below zero, and money
   * out without a category is under UNCATEGORIZED. `exceptional` is what of
   * that the user marked as such (below zero for a refund), which says nothing
   * about a usual month. Also the first month there is anything recorded.
   */
  async getMonthlySpending(
    profileId: string,
    from: Date,
    months: number,
    accountId?: string,
  ): Promise<{
    spent: Map<string, number[]>;
    exceptional: Map<string, number[]>;
    firstRecorded: Date | null;
  }> {
    const start = from.getUTCFullYear() * 12 + from.getUTCMonth();
    const lt = new Date(
      Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + months, 1),
    );
    const scope = { profileId, ...(accountId ? { accountId } : {}) };
    const [rows, first] = await Promise.all([
      this.prisma.transaction.findMany({
        where: { ...scope, isTransfer: false, date: { gte: from, lt } },
        select: {
          date: true,
          amount: true,
          debtPart: true,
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
      }),
      this.prisma.transaction.findFirst({
        where: scope,
        orderBy: { date: 'asc' },
        select: { date: true },
      }),
    ]);

    const all = new Map<string, number[]>();
    const usual = new Map<string, number[]>();
    const take = (
      from: Map<string, number[]>,
      id: string,
      month: number,
      amount: number,
    ) => {
      let figures = from.get(id);
      if (!figures) {
        figures = new Array<number>(months).fill(0);
        from.set(id, figures);
      }
      figures[month] -= amount;
    };
    for (const row of rows) {
      const month =
        row.date.getUTCFullYear() * 12 + row.date.getUTCMonth() - start;
      for (const line of row.splits.length > 0 ? row.splits : [row]) {
        const { category } = line;
        if (category && category.type !== 'EXPENSE') continue;
        const amount = spendingOf(line);
        // Money in without a category is income waiting for one.
        if (!category && amount > 0) continue;
        const id = category?.id ?? UNCATEGORIZED;
        take(all, id, month, amount);
        if (!line.exceptional) take(usual, id, month, amount);
      }
    }
    const round = (n: number) => Math.round(n * 100) / 100;
    const spent = new Map<string, number[]>();
    const exceptional = new Map<string, number[]>();
    for (const [id, figures] of all) {
      const shown = figures.map((n) => Math.max(0, round(n)));
      const without = usual.get(id);
      const rest = shown.map((n, i) =>
        round(n - Math.max(0, round(without?.[i] ?? 0))),
      );
      spent.set(id, shown);
      if (rest.some(Boolean)) exceptional.set(id, rest);
    }
    return { spent, exceptional, firstRecorded: first?.date ?? null };
  }

  /**
   * What each payment of the period was spending, with the rules of
   * getCategoryBreakdown: a refund is less spent, and what is not spending is
   * left out. `divisor` is what "average per month" divides by.
   */
  async getSpendingLines(query: GetReportsDto, profileId: string) {
    const { startDate, endDate } = this.getDateRange(query);
    const category = { select: { id: true, type: true } };
    const [divisor, rows] = await Promise.all([
      this.getAveragingDivisor(query, profileId),
      this.prisma.transaction.findMany({
        where: {
          profileId,
          isTransfer: false,
          ...(query.accountId ? { accountId: query.accountId } : {}),
          ...(startDate && endDate
            ? { date: { gte: startDate, lt: endDate } }
            : {}),
        },
        select: {
          ...SOURCE_SELECT,
          amount: true,
          debtPart: true,
          category,
          splits: { select: { amount: true, category } },
        },
      }),
    ]);
    const lines = rows.flatMap(({ splits, ...row }) => {
      const parts = splits.length ? splits : [row];
      const counted = parts.filter(
        (p) =>
          (!p.category || p.category.type === 'EXPENSE') &&
          // Money in without a category is income waiting for one
          (p.category || p.amount.toNumber() <= 0),
      );
      if (!counted.length) return [];
      const spent = -counted.reduce((sum, p) => sum + spendingOf(p), 0);
      return [{ ...row, spent: Math.round(spent * 100) / 100 }];
    });
    return { divisor, lines };
  }

  async getCostObjectBreakdown(query: GetReportsDto, profileId: string) {
    const { accountId } = query;

    if (!accountId) {
      return [];
    }

    const divisor = await this.getAveragingDivisor(query, profileId);

    // Build where clause for credit account transactions
    const where: any = { profileId, accountId, isTransfer: false };

    const { startDate, endDate } = this.getDateRange(query);
    if (startDate && endDate) {
      where.date = { gte: startDate, lt: endDate };
    }

    // Get all transactions for this account. The category type is loaded to tell
    // a refund on an expense category apart from real income.
    const transactions = await this.prisma.transaction.findMany({
      where,
      select: {
        amount: true,
        debtPart: true,
        costObject: { select: REPORT_COST_OBJECT_SELECT },
        category: { select: { type: true } },
        splits: {
          select: {
            amount: true,
            costObject: { select: REPORT_COST_OBJECT_SELECT },
            category: { select: { type: true } },
          },
        },
      },
    });

    // Group by cost object
    const costObjectMap = new Map<
      string,
      {
        id: string | null;
        name: string;
        icon: string;
        color: string;
        total: number;
        count: number;
      }
    >();

    // Add "Unassigned" bucket
    costObjectMap.set('unassigned', {
      id: null,
      name: 'Unassigned',
      icon: '❓',
      color: '#94a3b8',
      total: 0,
      count: 0,
    });

    const applyLine = (
      amount: number,
      costObject?: {
        id: string;
        name: string;
        icon: string;
        color: string | null;
      } | null,
      category?: { type: string } | null,
    ) => {
      const isRefund = amount > 0;
      // A refund on an expense category nets against what that cost object was
      // charged. Any other inflow (a card payment, a transfer, real income) has
      // no place in a spend breakdown.
      if (isRefund && category?.type !== 'EXPENSE') return;

      let key = 'unassigned';
      if (costObject) {
        key = costObject.id;
        if (!costObjectMap.has(key)) {
          costObjectMap.set(key, {
            id: costObject.id,
            name: costObject.name,
            icon: costObject.icon,
            color: costObject.color || '#6366f1',
            total: 0,
            count: 0,
          });
        }
      }

      const entry = costObjectMap.get(key)!;
      // Amounts spent are negative, so subtracting builds up the total and a
      // positive refund nets against it.
      entry.total -= amount;
      // A refund adjusts a charge that was already counted, so it isn't a
      // transaction of its own as far as the count goes.
      if (!isRefund) entry.count += 1;
    };

    transactions.forEach((t) => {
      // If transaction has splits, process each split separately
      if (t.splits && t.splits.length > 0) {
        t.splits.forEach((split) =>
          applyLine(split.amount.toNumber(), split.costObject, split.category),
        );
      } else {
        // No splits, use parent transaction
        applyLine(spendingOf(t), t.costObject, t.category);
      }
    });

    // Return sorted by total (descending), filter out zero totals
    // Both total and count are averaged so every figure in the chart reads per month
    return Array.from(costObjectMap.values())
      .filter((c) => c.total > 0)
      .map((c) => ({
        ...c,
        total: this.average(c.total, divisor),
        count:
          divisor > 1 ? Math.round((c.count / divisor) * 10) / 10 : c.count,
      }))
      .sort((a, b) => b.total - a.total);
  }

  /**
   * Number of calendar months covered by the requested period. Used as the
   * divisor for the "monthly average" view.
   *
   * Future months never count towards the divisor, so asking for the current
   * year in August averages over 8 months, not 12. For `all_time` (or a custom
   * range with an open end) the span is taken from the profile's own data.
   */
  async getPeriodMonths(
    query: GetReportsDto,
    profileId: string,
  ): Promise<number> {
    return (await this.getPeriodSpan(query, profileId)).months;
  }

  /** The months getPeriodMonths counts, from the first day of the first one. */
  async getPeriodSpan(
    query: GetReportsDto,
    profileId: string,
  ): Promise<{ first: Date; months: number }> {
    const { startDate, endDate } = this.getDateRange(query);

    let rangeStart = startDate;
    let rangeEnd = endDate; // exclusive

    if (!rangeStart || !rangeEnd) {
      const where: Prisma.TransactionWhereInput = { profileId };
      if (query.accountId) {
        where.accountId = query.accountId;
      }

      const [first, last] = await Promise.all([
        this.prisma.transaction.findFirst({
          where,
          orderBy: { date: 'asc' },
          select: { date: true },
        }),
        this.prisma.transaction.findFirst({
          where,
          orderBy: { date: 'desc' },
          select: { date: true },
        }),
      ]);

      if (!first || !last) {
        return { first: utcMonthStart(new Date()), months: 1 };
      }

      rangeStart = rangeStart ?? first.date;
      if (!rangeEnd) {
        rangeEnd = utcMonthStart(last.date, 1);
      }
    }

    // Don't let months that haven't happened yet dilute the average
    const nextMonth = utcMonthStart(new Date(), 1);
    if (rangeEnd > nextMonth) {
      rangeEnd = nextMonth;
    }

    const firstMonth = utcMonthStart(rangeStart);
    // endDate is exclusive, so step back a millisecond to get the last day covered
    const lastMonth = new Date(rangeEnd.getTime() - 1);
    const months =
      (lastMonth.getUTCFullYear() - firstMonth.getUTCFullYear()) * 12 +
      (lastMonth.getUTCMonth() - firstMonth.getUTCMonth()) +
      1;

    return { first: firstMonth, months: Math.max(1, months) };
  }

  private async getAveragingDivisor(
    query: GetReportsDto,
    profileId: string,
  ): Promise<number> {
    if (!query.averageMonthly) return 1;
    return this.getPeriodMonths(query, profileId);
  }

  private average(value: number, divisor: number): number {
    if (divisor <= 1) return value;
    return Math.round((value / divisor) * 100) / 100;
  }

  private getDateRange(query: GetTransactionsDto): {
    startDate?: Date;
    endDate?: Date;
  } {
    const {
      filterMode,
      month,
      year,
      startDate: customStart,
      endDate: customEnd,
    } = query;
    const now = new Date();

    switch (filterMode) {
      case 'year': {
        // Full year filter
        // Dates are stored as UTC midnight, so ranges are built in UTC.
        const y = year || now.getFullYear();
        return {
          startDate: new Date(Date.UTC(y, 0, 1)),
          endDate: new Date(Date.UTC(y + 1, 0, 1)),
        };
      }

      case 'custom':
        // Custom date range
        return {
          startDate: customStart ? utcDate(customStart, 0) : undefined,
          endDate: customEnd ? utcDate(customEnd, 1) : undefined,
        };

      case 'all_time':
        // No date filter
        return { startDate: undefined, endDate: undefined };

      case 'month':
      default: {
        // Default monthly filter
        const targetYear = year || now.getFullYear();
        const targetMonth = month || now.getMonth() + 1;
        return {
          startDate: new Date(Date.UTC(targetYear, targetMonth - 1, 1)),
          endDate: new Date(Date.UTC(targetYear, targetMonth, 1)),
        };
      }
    }
  }
}

/** The first of a date's UTC month, or of the month `plusMonths` after it. */
function utcMonthStart(date: Date, plusMonths = 0): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + plusMonths, 1),
  );
}

/** UTC midnight of a YYYY-MM-DD (or ISO) string, offset by `plusDays`. */
function utcDate(value: string, plusDays: number): Date {
  const [y, m, d] = value.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + plusDays));
}
