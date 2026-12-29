/**
 * Expense utility functions extracted for testing
 */

export interface TransactionSplit {
  id?: string;
  amount: number;
  categoryId?: string | null;
  description?: string | null;
}

export interface Transaction {
  id: string;
  date: string;
  description: string;
  /** What it is called; `description` is the bank's own text. */
  title?: string;
  amount: number;
  categoryId: string | null;
  notes?: string;
  splits?: TransactionSplit[];
  accountId?: string | null;
  account?: { id: string; name: string; type?: string } | null;
  isTransfer?: boolean;
  transferId?: string | null;
  transferAccountId?: string | null;
  transferAccount?: { id: string; name: string; type?: string } | null;
  /** The loan it is a payment of, and how much of it paid that off (negative, like `amount`). */
  loan?: { id: string; name: string } | null;
  debtPart?: number | string | null;
}

export interface Category {
  id: string;
  name: string;
  type?: 'INCOME' | 'EXPENSE' | 'GOAL' | string;
  parentId: string | null;
  budget?: number;
}

export interface FilterOptions {
  filterText?: string;
  filterMinAmount?: number | null;
  filterMaxAmount?: number | null;
  filterDateFrom?: string;
  filterDateTo?: string;
  filterCategoryId?: string;
  filterType?: 'all' | 'expense' | 'income' | 'transfer' | string;
}

/**
 * Filter transactions based on various criteria
 */
export function filterTransactions(
  transactions: Transaction[],
  categories: Category[],
  options: FilterOptions
): Transaction[] {
  let filtered = [...transactions];

  // Filter by text (description or notes)
  if (options.filterText) {
    const lower = options.filterText.toLowerCase();
    filtered = filtered.filter(
      (t) =>
        t.description.toLowerCase().includes(lower) ||
        t.title?.toLowerCase().includes(lower) ||
        (t.notes && t.notes.toLowerCase().includes(lower))
    );
  }

  // Filter by min amount
  if (options.filterMinAmount !== null && options.filterMinAmount !== undefined) {
    filtered = filtered.filter((t) => Math.abs(t.amount) >= options.filterMinAmount!);
  }

  // Filter by max amount
  if (options.filterMaxAmount !== null && options.filterMaxAmount !== undefined) {
    filtered = filtered.filter((t) => Math.abs(t.amount) <= options.filterMaxAmount!);
  }

  // Filter by date from
  if (options.filterDateFrom) {
    filtered = filtered.filter(
      (t) => new Date(t.date).toISOString().split('T')[0] >= options.filterDateFrom!
    );
  }

  // Filter by date to
  if (options.filterDateTo) {
    filtered = filtered.filter(
      (t) => new Date(t.date).toISOString().split('T')[0] <= options.filterDateTo!
    );
  }

  // Filter by category (including subcategories for parent categories)
  if (options.filterCategoryId) {
    const wanted = categoryFilter(options.filterCategoryId, categories);
    filtered = filtered.filter((t) => inCategory(t, wanted));
  }

  // Filter by transaction type
  if (options.filterType && options.filterType !== 'all') {
    if (options.filterType === 'transfer') {
      filtered = filtered.filter((t) => !!t.isTransfer);
    } else if (options.filterType === 'expense') {
      filtered = filtered.filter((t) => !t.isTransfer && t.amount < 0);
    } else if (options.filterType === 'income') {
      filtered = filtered.filter((t) => !t.isTransfer && t.amount > 0);
    }
  }

  return filtered;
}

/**
 * Sort transactions by field with optional multi-level sorting
 */
export function sortTransactions(
  transactions: Transaction[],
  sortField: string,
  sortDirection: 'asc' | 'desc'
): Transaction[] {
  return [...transactions].sort((a, b) => {
    let result = compare(a, b, sortField, sortDirection);
    if (result !== 0) return result;

    // Secondary sort: Date (always descending)
    if (sortField !== 'date') {
      result = compare(a, b, 'date', 'desc');
      if (result !== 0) return result;
    }

    // Tertiary sort: Description (alphabetical)
    if (sortField !== 'description') {
      result = compare(a, b, 'description', 'asc');
    }

    return result;
  });
}

function compare(
  a: Transaction,
  b: Transaction,
  field: string,
  direction: 'asc' | 'desc'
): number {
  let valA: any = (a as any)[field];
  let valB: any = (b as any)[field];

  // Handle special cases
  if (field === 'date') {
    valA = new Date(valA).getTime();
    valB = new Date(valB).getTime();
  } else if (typeof valA === 'string') {
    valA = valA.toLowerCase();
    valB = (valB || '').toLowerCase();
  }

  if (valA < valB) return direction === 'asc' ? -1 : 1;
  if (valA > valB) return direction === 'asc' ? 1 : -1;
  return 0;
}

/**
 * Calculate remaining budget for a category
 */
export function calculateBudgetRemaining(
  categoryId: string,
  transactions: Transaction[],
  categories: Category[]
): number | null {
  const category = categories.find((c) => c.id === categoryId);
  if (!category || !category.budget) return null;

  // Sum all expenses for this category (and subcategories)
  const children = categories.filter((c) => c.parentId === categoryId).map((c) => c.id);
  const categoryIds = [categoryId, ...children];

  const spent = transactions
    .filter((t) => t.amount < 0 && categoryIds.includes(t.categoryId || ''))
    .reduce((sum, t) => sum + Math.abs(t.amount), 0);

  return category.budget - spent;
}

/**
 * Paginate array
 */
export function paginate<T>(items: T[], page: number, pageSize: number): T[] {
  const start = (page - 1) * pageSize;
  return items.slice(start, start + pageSize);
}

/**
 * Calculate total pages
 */
export function getTotalPages(totalItems: number, pageSize: number): number {
  return Math.ceil(totalItems / pageSize) || 1;
}

export interface MonthlyStats {
  income: number;
  expense: number;
}

type CategoryTest = (categoryId?: string | null) => boolean;

/** Whether a category is the one asked for or below it; `uncategorized` is none at all. */
export function categoryFilter(filter: string, categories: Category[]): CategoryTest {
  if (filter === 'uncategorized') return (id) => !id || id === 'uncategorized';
  const ids = new Set([filter, ...categories.filter((c) => c.parentId === filter).map((c) => c.id)]);
  return (id) => !!id && ids.has(id);
}

/** Whether anything of a transaction is in a category: any part of it when it is divided. */
export const inCategory = (t: Pick<Transaction, 'categoryId' | 'splits'>, wanted: CategoryTest) =>
  t.splits?.length ? t.splits.some((s) => wanted(s.categoryId)) : wanted(t.categoryId);

/** Whether it still asks for a category, or one of its parts does. As the server counts them. */
export const lacksCategory = (t: Pick<Transaction, 'categoryId' | 'splits' | 'isTransfer'> & { cashKey?: string | null }) =>
  !t.isTransfer && !t.cashKey && inCategory(t, categoryFilter('uncategorized', []));

/**
 * What a transaction adds to spending or income, by category: its parts when it
 * is split, and of a loan payment only what did not pay off the loan.
 */
export function countedLines(
  t: Pick<Transaction, 'amount' | 'categoryId' | 'splits' | 'debtPart'>,
): { amount: number; categoryId?: string | null }[] {
  if (t.splits && t.splits.length > 0) return t.splits;
  if (!t.debtPart) return [t];
  return [{ categoryId: t.categoryId, amount: Math.round((Number(t.amount) - Number(t.debtPart)) * 100) / 100 }];
}

/**
 * Calculate income and expense sums from transactions.
 * Positive amounts and INCOME category transactions are counted as income.
 * Negative amounts are counted as expenses (positive magnitude).
 * Split transactions are properly aggregated without dropping uncategorized splits.
 */
export function calculateMonthlyStats(
  transactions: Transaction[],
  categories: Category[],
): MonthlyStats {
  let income = 0;
  let expense = 0;

  const processLine = (amount: number | string, categoryId?: string | null) => {
    const numAmt = Number(amount);
    if (!Number.isFinite(numAmt)) return;

    const cat = categoryId ? categories.find((c) => c.id === categoryId) : null;
    const isIncome = cat?.type === 'INCOME' || numAmt > 0;

    if (isIncome) {
      income += numAmt;
    } else {
      // Expenses are stored as negative, so subtract to get positive magnitude
      expense -= numAmt;
    }
  };

  transactions.forEach((t) => {
    // Transfers are movements between accounts, not household income or expense
    if (t.isTransfer) return;

    countedLines(t).forEach((line) => processLine(line.amount, line.categoryId));
  });

  return { income, expense };
}
