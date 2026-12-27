import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../generated/client';
import { GetTransactionsDto } from '../transactions/get-transactions.dto';
import { GetReportsDto } from './dto/get-reports.dto';

/** The category fields the sankey aggregation reads off each loaded line. */
type SankeyCategory = {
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
      // a goal category is a savings contribution. The Sankey report applies
      // the same rule, so both reports agree on what counts as an expense.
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
        applyLine(t.amount.toNumber(), t.category);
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

  async getSankeyData(query: GetReportsDto, profileId: string) {
    const { accountId } = query;
    const { startDate, endDate } = this.getDateRange(query);
    const divisor = await this.getAveragingDivisor(query, profileId);

    // Build where clause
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
        category: { select: REPORT_CATEGORY_SELECT },
        splits: {
          select: {
            amount: true,
            category: { select: REPORT_CATEGORY_SELECT },
          },
        },
      },
    });

    const { totalIncome, incomeSources, expenseByCategory } =
      this.aggregateCashFlow(transactions);

    const nodes = [
      { id: 'Income' },
      { id: 'Savings' }, // Target for remainder
      ...Array.from(incomeSources.keys()).map((id) => ({ id })),
      ...Array.from(expenseByCategory.keys()).map((id) => ({ id })),
    ];
    // Remove duplicates (e.g. if 'Salary' is both input and output? Unlikely for category names)
    // Set for uniqueness
    const uniqueNodes = Array.from(new Set(nodes.map((n) => n.id))).map(
      (id) => ({ id }),
    );

    const links = [];

    // Income Sources -> "Income" node
    incomeSources.forEach((val, source) => {
      links.push({
        source: source,
        target: 'Income',
        value: this.average(val, divisor),
      });
    });

    let totalExpenses = 0;
    // "Income" node -> Expense Categories
    expenseByCategory.forEach((val, target) => {
      totalExpenses += val;
      links.push({
        source: 'Income',
        target: target,
        value: this.average(val, divisor),
      });
    });

    // Remainder -> Savings
    const savings = totalIncome - totalExpenses;
    if (savings > 0) {
      links.push({
        source: 'Income',
        target: 'Savings',
        value: this.average(savings, divisor),
      });
    }

    return { nodes: uniqueNodes, links };
  }

  /**
   * The cash-flow rules shared by the Sankey report and the Home Assistant
   * summary. Transfers are excluded by the caller; outflows to GOAL categories
   * are savings, not expenses; a negative amount on an INCOME category reduces
   * that income source; a positive amount on an EXPENSE category is a refund
   * that nets against the category. Categories whose net is not positive are
   * dropped, as the diagram has nothing to draw for them.
   */
  private aggregateCashFlow(
    transactions: Array<{
      amount: Prisma.Decimal;
      category: SankeyCategory;
      splits: Array<{ amount: Prisma.Decimal; category: SankeyCategory }>;
    }>,
  ) {
    let totalIncome = 0;
    // Money on GOAL categories, kept apart for callers that must account for
    // every euro (the Simulator): out is skipped below and in counts as income.
    let goalOut = 0;
    let goalIn = 0;
    const expenseBySubcategory = new Map<string, Map<string, number>>();
    const expenseByCategory = new Map<string, number>();
    const incomeSources = new Map<string, number>();

    const applyLine = (amount: number, category?: SankeyCategory) => {
      // An outflow to a goal category is a savings contribution, not an
      // expense. Leaving it out of the expense flows means it stays in the
      // "Savings" remainder, which is where the category breakdown puts it too.
      if (amount < 0 && category?.type === 'GOAL') {
        goalOut -= amount;
        return;
      }
      if (amount > 0 && category?.type === 'GOAL') goalIn += amount;

      // A negative amount on an income category is an income reversal (a
      // clawback, a bounced payment): it shrinks that income source rather
      // than creating an expense flow named after it.
      if (amount < 0 && category?.type === 'INCOME') {
        totalIncome += amount;
        incomeSources.set(
          category.name,
          (incomeSources.get(category.name) || 0) + amount,
        );
        return;
      }

      // Money flowing back into an expense category is a refund, not income: it
      // shrinks that category's outflow instead of adding a new source.
      if (amount > 0 && category?.type !== 'EXPENSE') {
        totalIncome += amount;
        // Group income by category if present, else 'Other Income'
        const sourceName = category ? category.name : 'Other Income';
        incomeSources.set(
          sourceName,
          (incomeSources.get(sourceName) || 0) + amount,
        );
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
        t.splits.forEach((split) =>
          applyLine(split.amount.toNumber(), split.category),
        );
      } else {
        // No splits, use parent transaction
        applyLine(t.amount.toNumber(), t.category);
      }
    });

    // A category refunded more than it was charged has no outflow left to draw,
    // so drop it before it becomes an orphan node. What came in beyond what
    // went out is returned as `netInflow`, for callers that must account for
    // every euro (the Simulator); the diagrams ignore it.
    let netInflow = 0;
    expenseByCategory.forEach((val, target) => {
      if (val <= 0) {
        netInflow -= val;
        expenseByCategory.delete(target);
      }
    });
    // Likewise an income source reversed in full has nothing left to draw.
    incomeSources.forEach((val, source) => {
      if (val <= 0) incomeSources.delete(source);
    });

    return {
      totalIncome,
      incomeSources,
      expenseByCategory,
      netInflow,
      goalOut,
      goalIn,
      expenseBySubcategory,
    };
  }

  /**
   * Income, expenses and net for a date range, with exactly the rules the
   * Sankey report uses. Used by the Home Assistant summary.
   */
  async getCashFlowTotals(
    profileId: string,
    range: { gte: Date; lt: Date },
  ): Promise<{ income: number; expenses: number; net: number }> {
    const transactions = await this.prisma.transaction.findMany({
      where: { profileId, isTransfer: false, date: range },
      select: {
        amount: true,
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
        category: { select: REPORT_CATEGORY_SELECT },
        splits: {
          select: {
            amount: true,
            category: { select: REPORT_CATEGORY_SELECT },
          },
        },
      },
    });

    const buckets = new Map<string, typeof transactions>();
    for (let i = 0; i < months; i++) {
      buckets.set(
        keyOf(
          new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + i, 1)),
        ),
        [],
      );
    }
    for (const t of transactions) buckets.get(keyOf(t.date))?.push(t);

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
      } = this.aggregateCashFlow(rows);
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
      };
    });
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
        applyLine(t.amount.toNumber(), t.costObject, t.category);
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
