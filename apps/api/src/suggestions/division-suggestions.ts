import type { RulePartFacts, SplitFacts } from '../rules/division';
import { divide } from '../rules/division';
import { Entry, fillerWords, payeeOf } from './history';
import { phrasesOf } from './phrases';
import { conditionsKey, type Matches } from './rule-suggestions';

/**
 * Rules that divide a payment, worth adding or changing because the user
 * keeps dividing such payments the same way by hand. Pure functions.
 */

export interface DividedEntry extends Entry {
  /** Its parts when it is divided. */
  parts: SplitFacts[];
  /** The rule that divided it; null when the user did. */
  dividedBy: string | null;
  /** When it came in. */
  createdAt: Date;
}

export interface DividingFacts {
  id: string;
  enabled: boolean;
  mode: 'AUTO_APPLY' | 'SUGGEST';
  conditionsJson: string;
  parts: RulePartFacts[];
  createdAt: Date;
  changedAt: Date | null;
}

export interface NewDivision {
  kind: 'rule-divide';
  /** The words it looks for. */
  text: string;
  conditionsJson: string;
  parts: RulePartFacts[];
  /** Of the last `total` such payments, `agree` were divided like this. */
  agree: number;
  total: number;
}

/** They keep dividing its payments by hand, and not as it says. */
export interface DivisionChange {
  kind: 'rule-parts';
  ruleId: string;
  parts: RulePartFacts[];
  agree: number;
  total: number;
}

/** So many alike before a rule is offered, and before one is changed. */
const ALIKE = 3;
const ALIKE_TO_CHANGE = 2;
/** Whoever divides only some of them would not want a rule for all. */
const MIN_SHARE = 0.8;
const MAX_NEW = 5;

const cents = (amount: number) => Math.round(Math.abs(amount) * 100);
const monthKey = (d: Date) => d.getUTCFullYear() * 12 + d.getUTCMonth();
const byDate = (a: Entry, b: Entry) => b.date.getTime() - a.date.getTime();
const keyOf = (p: { categoryId: string | null; costObjectId: string | null }) =>
  `${p.categoryId ?? ''}|${p.costObjectId ?? ''}`;

/** The same percentage in all of them: whole, a half, or with one decimal.
 * Two cents either way, for what was rounded by hand. */
function percentIn(rows: { part: number; whole: number }[]): number | null {
  const first = (100 * rows[0].part) / rows[0].whole;
  const options = [1, 2, 10].map((n) => Math.round(first * n) / n);
  return (
    options.find(
      (p) =>
        p > 0 && rows.every((r) => Math.abs((r.whole * p) / 100 - r.part) <= 2),
    ) ?? null
  );
}

/**
 * The one way in which all of these were divided: what is always the same
 * amount, what always the same percentage, and the part that took the rest.
 * Null when there is none.
 */
export function recipeOf(rows: DividedEntry[]): RulePartFacts[] | null {
  const keys = rows[0].parts.map(keyOf);
  if (keys.length < 2 || new Set(keys).size !== keys.length) return null;
  const wholes = rows.map((r) => cents(r.amount));
  const table = rows.map((r) => new Map(r.parts.map((p) => [keyOf(p), p])));
  if (
    rows.some((r) => r.parts.length !== keys.length) ||
    table.some((parts) => keys.some((k) => !parts.has(k))) ||
    // A part that goes the other way, such as a discount, has no rule
    rows.some((r) => r.parts.some((p) => p.amount < 0 !== r.amount < 0))
  ) {
    return null;
  }
  const parts = keys.map((key) => {
    const own = table.map((t) => t.get(key)!);
    const amounts = own.map((p) => cents(p.amount));
    const same = amounts.every((a) => a === amounts[0]);
    const percent = same
      ? null
      : percentIn(amounts.map((part, i) => ({ part, whole: wholes[i] })));
    const said = new Set(own.map((p) => p.description ?? ''));
    return {
      kind: same
        ? ('AMOUNT' as const)
        : percent
          ? ('PERCENT' as const)
          : ('REST' as const),
      value: same ? amounts[0] / 100 : percent,
      categoryId: own[0].categoryId,
      costObjectId: own[0].costObjectId,
      description: said.size === 1 ? own[0].description : null,
      size: amounts[0],
    };
  });
  const open = parts.filter((p) => p.kind === 'REST');
  if (open.length > 1) return null;
  // Nothing varies on its own: the largest takes the rest
  const rest = open[0] ?? parts.reduce((a, b) => (b.size > a.size ? b : a));
  return parts.map(({ size: _size, ...p }) =>
    p.categoryId === rest.categoryId && p.costObjectId === rest.costObjectId
      ? { ...p, kind: 'REST', value: null }
      : p,
  );
}

const partText = (p: RulePartFacts) => `${p.kind}:${p.value ?? ''}:${keyOf(p)}`;
export const partsKey = (parts: RulePartFacts[]) =>
  parts.map(partText).sort().join(',');

/** Whether the user's own division is what these parts would give. */
function isAsSaid(parts: RulePartFacts[], row: DividedEntry): boolean {
  const splits = divide(parts, row.amount);
  if (!splits || splits.length !== row.parts.length) return false;
  const said = new Map(splits.map((s) => [keyOf(s), cents(s.amount)]));
  return row.parts.every(
    (p) => Math.abs((said.get(keyOf(p)) ?? -9) - cents(p.amount)) <= 2,
  );
}

export function suggestDivisions(
  entries: DividedEntry[],
  rules: DividingFacts[],
  matches: Matches,
  dismissed: (suggestion: NewDivision) => boolean = () => false,
): NewDivision[] {
  const known = entries
    .filter((e) => e.categoryId || e.parts.length)
    .sort(byDate);
  const byHand = known.filter((e) => e.parts.length > 1 && !e.dividedBy);
  if (byHand.length < ALIKE) return [];

  const filler = fillerWords(
    known
      .filter((e) => e.categoryId)
      .map((e) => ({
        payee: payeeOf(e.description),
        categoryId: e.categoryId!,
      })),
  );
  const candidates = new Map<string, DividedEntry[]>();
  for (const row of byHand) {
    for (const phrase of phrasesOf(row.description, filler)) {
      candidates.set(phrase, [...(candidates.get(phrase) ?? []), row]);
    }
  }
  // Two words rather than one, which could catch strangers later
  const preference = (text: string) => [2, 0, 1][text.split(' ').length - 1];
  const existing = new Set(rules.map((r) => conditionsKey(r.conditionsJson)));
  const taken = new Set<string>();
  const found: NewDivision[] = [];
  for (const [text, rows] of [...candidates].sort(
    ([a, x], [b, y]) => y.length - x.length || preference(a) - preference(b),
  )) {
    if (found.length >= MAX_NEW) break;
    if (rows.length < ALIKE || rows.some((r) => taken.has(r.id))) continue;
    const parts = recipeOf(rows.slice(0, ALIKE));
    if (!parts) continue;
    const alike = rows.filter((r) => isAsSaid(parts, r));
    if (alike.length < ALIKE) continue;
    if (new Set(alike.map((r) => monthKey(r.date))).size < 2) continue;

    const conditionsJson = JSON.stringify({
      operator: 'AND',
      conditions: [
        {
          field: 'description',
          operator: 'contains',
          value: text,
          caseSensitive: false,
        },
      ],
    });
    if (existing.has(conditionsKey(conditionsJson))) continue;
    // Since they began to divide it like this, whatever else it would catch
    const since = alike[alike.length - 1].date;
    const selected = known.filter(
      (e) => e.date >= since && matches(conditionsJson, e),
    );
    // A rule has them already, or they switched off one that said the same
    const said = rules.filter(
      (r) => r.enabled || partsKey(r.parts) === partsKey(parts),
    );
    if (selected.some((e) => said.some((r) => matches(r.conditionsJson, e))))
      continue;
    if (alike.length / selected.length < MIN_SHARE) continue;
    const suggestion: NewDivision = {
      kind: 'rule-divide',
      text,
      conditionsJson,
      parts,
      agree: alike.length,
      total: selected.length,
    };
    // A "no" is not about the words: a narrower one would be the same offer
    for (const row of rows) taken.add(row.id);
    if (!dismissed(suggestion)) found.push(suggestion);
  }
  return found;
}

/** Rules whose payments the user keeps dividing differently. */
export function reviewDivisions(
  entries: DividedEntry[],
  rules: DividingFacts[],
  matches: Matches,
): DivisionChange[] {
  return rules.flatMap((rule) => {
    if (!rule.enabled) return [];
    const since = rule.changedAt ?? rule.createdAt;
    const last = entries
      .filter((e) => e.createdAt >= since && matches(rule.conditionsJson, e))
      .sort(byDate)
      .slice(0, ALIKE_TO_CHANGE);
    if (last.length < ALIKE_TO_CHANGE) return [];
    if (last.some((e) => e.dividedBy || e.parts.length < 2)) return [];
    const parts = recipeOf(last);
    if (!parts || partsKey(parts) === partsKey(rule.parts)) return [];
    // One of an unusual size, divided as the rule says after all
    if (last.some((e) => isAsSaid(rule.parts, e))) return [];
    return [
      {
        kind: 'rule-parts',
        ruleId: rule.id,
        parts,
        agree: last.length,
        total: last.length,
      },
    ];
  });
}
