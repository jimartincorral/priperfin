import { Entry, fillerWords, leadingPhrases, payeeOf } from './history';

/**
 * Categories worth creating or merging. Pure functions.
 */

export interface CategoryFacts {
  id: string;
  name: string;
  type: string;
  parentId: string | null;
  /** Transactions and parts of split ones, ever. */
  uses: number;
  usesLastYear: number;
  firstUse: Date | null;
  /** Has a budget, a savings goal, a wallet or subcategories: it is there on
   * purpose. */
  settled: boolean;
}

export interface CategorySuggestion {
  /**
   * - category-split: one shop or kind of shop is a large part of `fromId`.
   * - category-new: a kind of spending that is not in any category yet.
   * - category-merge: `fromId` is hardly used and could go into `intoId`.
   */
  kind: 'category-split' | 'category-new' | 'category-merge';
  /** What the transactions have in common. */
  basis: { kind: 'words' | 'mcc'; text: string } | null;
  /** A name taken from the transactions; null for a merchant category code. */
  name: string | null;
  fromId: string | null;
  /** The group the new category would be in, or the category to merge into. */
  intoId: string | null;
  transactionIds: string[];
  /** Spent on them, and the part that is of the category's total. */
  amount: number;
  share: number | null;
}

const MIN_SPLIT_ROWS = 8;
const MIN_NEW_ROWS = 6;
/** Reorganising is a matter of taste: a few ideas, not a list. */
const MAX_SPLITS = 3;

const monthKey = (d: Date) => d.getUTCFullYear() * 12 + d.getUTCMonth();
const months = (rows: Entry[]) =>
  new Set(rows.map((r) => monthKey(r.date))).size;
const total = (rows: Entry[]) => rows.reduce((sum, r) => sum - r.amount, 0);

interface Cluster {
  basis: { kind: 'words' | 'mcc'; text: string };
  rows: Entry[];
  /** Different shops, not one shop in different towns. */
  shops: number;
}

/** The words of a description from the payee on. */
function payeeWords(description: string, filler: Set<string>): string[] {
  const words = payeeOf(description).split(' ');
  const [longest] = leadingPhrases(words, filler);
  return longest ? longest.split(' ') : [];
}

/**
 * Words that follow several different names, such as the town: "Mercadona
 * Madrid" and "Mercadona Valencia" are one shop, "Farmacia Lopez" and
 * "Farmacia Central" are two.
 */
function sharedWords(entries: Entry[], filler: Set<string>): Set<string> {
  const after = new Map<string, Set<string>>();
  for (const { description } of entries) {
    const [first, ...rest] = payeeWords(description, filler);
    for (const word of rest) {
      after.set(word, (after.get(word) ?? new Set()).add(first));
    }
  }
  return new Set([...after].filter(([, s]) => s.size > 1).map(([w]) => w));
}

/** The same kind of shop by its card network code, or the same first word. */
function clusters(
  rows: Entry[],
  filler: Set<string>,
  shared: Set<string>,
): Cluster[] {
  const found = new Map<string, Cluster & { names: Set<string> }>();
  const add = (
    kind: 'words' | 'mcc',
    text: string,
    row: Entry,
    name: string,
  ) => {
    const key = `${kind}:${text}`;
    const cluster = found.get(key) ?? {
      basis: { kind, text },
      rows: [],
      shops: 0,
      names: new Set<string>(),
    };
    cluster.rows.push(row);
    cluster.names.add(name);
    cluster.shops = cluster.names.size;
    found.set(key, cluster);
  };
  for (const row of rows) {
    const [first, second] = payeeWords(row.description, filler);
    if (first) {
      add('words', first, row, second && !shared.has(second) ? second : '');
    }
    if (row.mcc) add('mcc', row.mcc, row, first ?? '');
  }
  // One shop's code only repeats what its name says better.
  return [...found.values()].filter(
    (c) => c.basis.kind === 'words' || c.shops >= 3,
  );
}

/** The first two words most of them share, or the first one. */
function nameOf(cluster: Cluster, filler: Set<string>): string | null {
  if (cluster.basis.kind === 'mcc') return null;
  const counts = new Map<string, number>();
  for (const row of cluster.rows) {
    const words = payeeOf(row.description).split(' ');
    const pair = leadingPhrases(words, filler).find(
      (p) => p.split(' ').length === 2,
    );
    if (pair) counts.set(pair, (counts.get(pair) ?? 0) + 1);
  }
  const shared = [...counts].find(([, n]) => n >= cluster.rows.length * 0.9);
  const name = shared ? shared[0] : cluster.basis.text;
  return name.replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase());
}

export function suggestCategories(
  /** The last twelve months. */
  entries: Entry[],
  /** Those without a category that nothing is suggested for. */
  unknown: Entry[],
  categories: CategoryFacts[],
  now: Date,
): CategorySuggestion[] {
  const filler = fillerWords(
    entries.map((e) => ({
      payee: payeeOf(e.description),
      categoryId: e.categoryId ?? '',
    })),
  );
  const shared = sharedWords(entries, filler);
  const names = new Set(categories.map((c) => payeeOf(c.name)));
  const isNew = (name: string | null) =>
    name === null || !names.has(payeeOf(name));
  const spending = entries.filter((e) => e.amount < 0);
  const all = total(spending);
  const found: CategorySuggestion[] = [];

  // New: spending that keeps coming back and fits nothing there is.
  let left = unknown.filter((e) => e.amount < 0);
  const fresh = clusters(left, filler, shared).sort(
    (a, b) => b.rows.length - a.rows.length,
  );
  for (const cluster of fresh) {
    const ids = new Set(left.map((e) => e.id));
    const rows = cluster.rows.filter((r) => ids.has(r.id));
    if (rows.length < MIN_NEW_ROWS || months(rows) < 2) continue;
    const name = nameOf(cluster, filler);
    if (!isNew(name)) continue;
    found.push({
      kind: 'category-new',
      basis: cluster.basis,
      name,
      fromId: null,
      intoId: null,
      transactionIds: rows.map((r) => r.id),
      amount: total(rows),
      share: null,
    });
    const used = new Set(rows.map((r) => r.id));
    left = left.filter((e) => !used.has(e.id));
  }

  // Split: at most one per category, the largest part of it. A kind of shop
  // is worth its own category sooner than one shop, which only is when it
  // makes up much of a large category that has no finer division yet.
  const splits: CategorySuggestion[] = [];
  for (const category of categories) {
    if (category.type !== 'EXPENSE') continue;
    const rows = spending.filter(
      (e) => e.categoryId === category.id && !e.split,
    );
    const sum = total(rows);
    if (rows.length < MIN_SPLIT_ROWS * 1.5 || sum < all * 0.05) continue;
    const divided =
      !!category.parentId || categories.some((c) => c.parentId === category.id);
    const parts = clusters(rows, filler, shared)
      .map((c) => ({
        ...c,
        share: total(c.rows) / sum,
        several: c.shops >= 3,
      }))
      .filter(
        (c) =>
          c.rows.length >= MIN_SPLIT_ROWS &&
          c.rows.length <= rows.length * 0.85 &&
          c.share <= 0.75 &&
          (c.several
            ? c.share >= 0.25
            : c.share >= 0.4 && sum >= all * 0.1 && !divided) &&
          months(c.rows) >= 4 &&
          isNew(nameOf(c, filler)),
      )
      .sort(
        (a, b) => Number(b.several) - Number(a.several) || b.share - a.share,
      );
    const part = parts[0];
    if (!part) continue;
    splits.push({
      kind: 'category-split',
      basis: part.basis,
      name: nameOf(part, filler),
      fromId: category.id,
      intoId: category.parentId ?? category.id,
      transactionIds: part.rows.map((r) => r.id),
      amount: total(part.rows),
      share: part.share,
    });
  }
  splits.sort((a, b) => b.amount - a.amount);
  found.push(...splits.slice(0, MAX_SPLITS));

  // Merge: in use for a long time, and hardly ever.
  const halfYearAgo = new Date(now.getTime() - 183 * 86_400_000);
  for (const category of categories) {
    if (
      !category.parentId ||
      category.settled ||
      category.uses === 0 ||
      category.usesLastYear > 2 ||
      !category.firstUse ||
      category.firstUse > halfYearAgo
    ) {
      continue;
    }
    found.push({
      kind: 'category-merge',
      basis: null,
      name: null,
      fromId: category.id,
      intoId: category.parentId,
      transactionIds: [],
      amount: 0,
      share: null,
    });
  }
  return found;
}
