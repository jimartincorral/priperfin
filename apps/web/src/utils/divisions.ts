import type { RulePart, RulePartKind, SplitPart } from '../api/client';
import { i18n } from '../i18n/i18n';
import { categoryChoices, categoryName, toCents, type CashCategory } from './cash';
import { money } from './recurring';

/**
 * Dividing a payment over several categories by hand, and turning that into a
 * rule. Pure functions in whole cents, and how a division reads.
 */

const t = (key: string, params?: Record<string, string | number>) => i18n.t(`divide.${key}`, params);

/** `key_one` for one, `key` for any other number, given as `{count}`. */
export const countText = (key: string, count: number, params: Record<string, string | number> = {}) =>
  t(count === 1 ? `${key}_one` : key, { count, ...params });

/** As the server allows. */
export const MOST_PARTS = 10;

/** One line of the window that divides a payment. */
export interface Row {
  /** As typed. Positive; below zero for a part that goes the other way, such as a discount. */
  amount: string;
  /** Said by the user. The first that is not takes what is left. */
  typed: boolean;
  categoryId: string;
  costObjectId: string;
  description: string;
  exceptional: boolean;
  /** What a rule would do with it; null to follow from the rest. */
  kind: RulePartKind | null;
}

const typed = (cents: number) => String(cents / 100);
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
const keyOf = (p: { categoryId?: string | null; costObjectId?: string | null }) =>
  `${p.categoryId || ''}|${p.costObjectId || ''}`;

export const emptyRow = (): Row => ({
  amount: '', typed: false, categoryId: '', costObjectId: '', description: '', exceptional: false, kind: null,
});

/** The one that takes what is left; -1 when the user said all of them. */
export const openRow = (rows: Row[]) => rows.findIndex((r) => !r.typed);

/** With what is left given to the one that takes it. */
export function fill(rows: Row[], total: number): Row[] {
  const at = openRow(rows);
  if (at < 0) return rows;
  const left = toCents(Math.abs(total)) - sum(rows.filter((_, i) => i !== at).map((r) => toCents(r.amount)));
  return rows.map((r, i) => (i === at ? { ...r, amount: left > 0 ? typed(left) : '' } : r));
}

const largest = (cents: number[]) => cents.indexOf(Math.max(...cents));

interface Payment {
  amount: number | string;
  categoryId?: string | null;
  costObjectId?: string | null;
  exceptional?: boolean;
  /** Amounts come as text from the server. */
  splits?: (Omit<SplitPart, 'amount'> & { amount: number | string })[] | null;
}

/**
 * What the window starts with: how it is divided now, else what a rule says,
 * else its own category for what is left, and one part to fill in. A mark of
 * the whole payment goes to each part.
 */
export function startRows(payment: Payment, said: { parts: RulePart[]; splits: SplitPart[] | null } | null): Row[] {
  const total = Number(payment.amount);
  const sign = total < 0 ? -1 : 1;
  const exceptional = !payment.splits?.length && !!payment.exceptional;
  const splits = payment.splits?.length ? payment.splits : said?.splits;
  if (splits?.length) {
    const cents = splits.map((s) => sign * toCents(s.amount));
    const kinds = new Map(said?.parts.map((p) => [keyOf(p), p.kind]));
    const rest = splits.findIndex((s) => kinds.get(keyOf(s)) === 'REST');
    const open = rest >= 0 ? rest : largest(cents);
    return splits.map((s, i) => ({
      amount: typed(cents[i]),
      typed: i !== open,
      categoryId: s.categoryId ?? '',
      costObjectId: s.costObjectId ?? '',
      description: s.description ?? '',
      exceptional: exceptional || !!s.exceptional,
      kind: null,
    }));
  }
  if (said) {
    // Its amounts do not fit: the user says what each part is this time
    return fill([...said.parts].sort((a, b) => +(b.kind === 'REST') - +(a.kind === 'REST')).map((p) => ({
      ...emptyRow(),
      categoryId: p.categoryId ?? '',
      costObjectId: p.costObjectId ?? '',
      description: p.description ?? '',
      exceptional,
    })), total);
  }
  return fill([
    { ...emptyRow(), categoryId: payment.categoryId ?? '', costObjectId: payment.costObjectId ?? '', exceptional },
    { ...emptyRow(), exceptional },
  ], total);
}

/** What is not in any part yet, in cents; below zero when they are too much. */
export const leftOver = (rows: Row[], total: number) =>
  toCents(Math.abs(total)) - sum(rows.map((r) => toCents(r.amount)));

/** They add up, and none of them is nothing. */
export const isComplete = (rows: Row[], total: number) =>
  rows.length > 1 && leftOver(rows, total) === 0 && rows.every((r) => toCents(r.amount) !== 0);

export function splitsOf(rows: Row[], total: number): SplitPart[] {
  const sign = total < 0 ? -1 : 1;
  return rows.map((r) => ({
    amount: (sign * toCents(r.amount)) / 100,
    categoryId: r.categoryId || null,
    costObjectId: r.costObjectId || null,
    description: r.description.trim() || null,
    exceptional: r.exceptional,
  }));
}

/** The roundest percentage that gives this amount, to the cent or nearly. */
export function percentOf(part: number, whole: number): number {
  const exact = (100 * part) / whole;
  const options = [1, 2, 10, 100].map((n) => Math.round(exact * n) / n);
  return options.find((p) => Math.abs((whole * p) / 100 - part) <= 1) ?? options[3];
}

/**
 * What a rule would do with each part: as the user chose, else always the
 * same amount. One takes the rest: chosen, or what took it here, or the
 * largest.
 */
export function kindsOf(rows: Row[], parts: RulePart[] = []): RulePartKind[] {
  const before = new Map(parts.map((p) => [keyOf(p), p.kind]));
  const kinds = rows.map((r) => r.kind ?? before.get(keyOf(r)) ?? 'AMOUNT');
  const chosen = rows.findIndex((r) => r.kind === 'REST');
  const known = kinds.indexOf('REST');
  const open = openRow(rows);
  const rest = chosen >= 0 ? chosen : known >= 0 ? known : open >= 0 ? open : largest(rows.map((r) => toCents(r.amount)));
  return kinds.map((k, i) => (i === rest ? 'REST' : k === 'REST' ? 'AMOUNT' : k));
}

export function partsOf(rows: Row[], total: number, kinds: RulePartKind[]): RulePart[] {
  const whole = toCents(Math.abs(total));
  return rows.map((r, i) => {
    const cents = toCents(r.amount);
    return {
      kind: kinds[i],
      value: kinds[i] === 'AMOUNT' ? cents / 100 : kinds[i] === 'PERCENT' ? percentOf(cents, whole) : null,
      categoryId: r.categoryId || null,
      costObjectId: r.costObjectId || null,
      description: r.description.trim() || null,
    };
  });
}

/** Whether a rule can say this at all; a discount goes the other way. */
export const canBeRule = (rows: Row[]) =>
  rows.length > 1 && rows.length <= MOST_PARTS && rows.every((r) => toCents(r.amount) > 0);

/** What keeps the parts of a rule from being saved, for the user to read. */
export function partsProblem(parts: RulePart[]): string | null {
  if (parts.length < 2) return t('problem_two');
  if (parts.some((p) => p.kind !== 'REST' && !(Number(p.value) > 0))) return t('problem_value');
  const percent = sum(parts.filter((p) => p.kind === 'PERCENT').map((p) => Number(p.value)));
  return percent >= 100 ? t('problem_percent') : null;
}

// ---- What a rule looks for ----

export const conditionsFor = (words: string) => JSON.stringify({
  operator: 'AND',
  conditions: [{ field: 'description', operator: 'contains', value: words.trim() }],
});

/** "telco → Mobile + Internet" */
export function ruleName(words: string, parts: { categoryId: string | null }[], categories: CashCategory[]): string {
  const names = [...new Set(parts.map((p) => categoryName(categories, p.categoryId)))];
  return `${words.trim()} → ${names.join(' + ')}`.slice(0, 100);
}

// ---- How it reads ----

export const percentText = (value: number | string) =>
  `${Number(value).toLocaleString(i18n.getLocale(), { maximumFractionDigits: 2 })}\u00a0%`;

const whatFor = (p: { categoryId: string | null; description: string | null }, categories: CashCategory[]) =>
  p.categoryId || !p.description ? categoryName(categories, p.categoryId) : p.description;

/** "€30.00 Mobile · €35.00 Internet" */
export const splitsText = (splits: SplitPart[], categories: CashCategory[]) =>
  splits.map((s) => `${money(Number(s.amount))} ${whatFor(s, categories)}`).join(' · ');

/** "€30.00 Mobile · the rest Internet" */
export const partsText = (parts: RulePart[], categories: CashCategory[]) =>
  // What is left is said last, wherever it stands
  [...parts].sort((a, b) => +(a.kind === 'REST') - +(b.kind === 'REST')).map((p) => {
    const share = p.kind === 'AMOUNT' ? money(Number(p.value)) : p.kind === 'PERCENT' ? percentText(p.value!) : t('the_rest');
    return `${share} ${whatFor(p, categories)}`;
  }).join(' · ');

export interface CategoryGroup {
  /** Null when there is only one group. */
  label: string | null;
  choices: { id: string; label: string }[];
}

/**
 * The categories to choose from for the parts of a payment. Money that comes
 * in can be income, or an expense that came back. What is chosen already
 * stays in the list, whatever it is.
 */
export function categoryGroups(categories: CashCategory[], withIncome: boolean, chosen: (string | null)[] = []): CategoryGroup[] {
  const isIncome = (c: CashCategory) => c.type === 'INCOME';
  const shown = categories.filter((c) =>
    chosen.includes(c.id) || (isIncome(c) ? withIncome : c.type !== 'GOAL'));
  // The list itself only knows expenses
  const choices = (list: CashCategory[]) => categoryChoices(list.map((c) => ({ ...c, type: undefined })));
  const income = choices(shown.filter(isIncome));
  const expenses = choices(shown.filter((c) => !isIncome(c)));
  if (!income.length) return [{ label: null, choices: expenses }];
  return [
    { label: i18n.t('common.expenses'), choices: expenses },
    { label: i18n.t('common.income'), choices: income },
  ];
}
