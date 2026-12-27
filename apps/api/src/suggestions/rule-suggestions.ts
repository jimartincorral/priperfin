import { Entry, fillerWords, leading, payeeOf } from './history';

/**
 * Rules worth adding, and rules worth changing, judged by what the user did
 * with the transactions. Pure functions; `matches` is the rule evaluator, so a
 * suggestion is only made for conditions that really select those transactions.
 */

export interface RuleFacts {
  id: string;
  enabled: boolean;
  categoryId: string | null;
  mode: 'AUTO_APPLY' | 'SUGGEST';
  conditionsJson: string;
  createdAt: Date;
  lastMatched: Date | null;
  /** When what it does last changed: what came before was another rule. */
  changedAt: Date | null;
}

export interface NewRule {
  kind: 'rule-new';
  field: 'description' | 'mcc';
  /** The words or the merchant category code it looks for. */
  text: string;
  conditionsJson: string;
  categoryId: string;
  agree: number;
  total: number;
}

export interface RuleChange {
  /**
   * - rule-automatic: it only suggests, and is always accepted.
   * - rule-category: its transactions keep being moved to `categoryId`.
   * - rule-corrected: they keep being moved, but not to one category.
   * - rule-unused: nothing has matched it for over a year.
   */
  kind: 'rule-automatic' | 'rule-category' | 'rule-corrected' | 'rule-unused';
  ruleId: string;
  /** rule-category only: where they were moved to. */
  categoryId: string | null;
  agree: number;
  total: number;
}

export type RuleSuggestion = NewRule | RuleChange;
export type Matches = (conditionsJson: string, entry: Entry) => boolean;

const DAY = 86_400_000;
const MIN_SUPPORT = 5;
const MIN_SHARE = 0.9;
const MAX_NEW_RULES = 10;
/** Over a year, so a yearly bill gets its chance. */
const UNUSED_DAYS = 400;

const monthKey = (d: Date) => d.getUTCFullYear() * 12 + d.getUTCMonth();

/** Conditions as a comparable text, whatever the order or the capitals. */
export function conditionsKey(conditionsJson: string): string {
  try {
    const { conditions } = JSON.parse(conditionsJson) as {
      conditions?: { field?: string; operator?: string; value?: unknown }[];
    };
    return (conditions ?? [])
      .map((c) => `${c.field}:${c.operator}:${JSON.stringify(c.value)}`)
      .map((c) => c.toLowerCase())
      .sort()
      .join('|');
  } catch {
    return conditionsJson;
  }
}

/**
 * The start of a description as the bank writes it, from the first word that
 * names the payee: one to three words in a row, as a rule can look for them.
 */
function phrasesOf(description: string, filler: Set<string>): string[] {
  const words = description
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  const changes = (w: string) => (w.match(/\d/g) ?? []).length >= 2;
  const start = words.findIndex(
    (w) => w.length > 2 && !/^\d+$/.test(w) && !changes(w) && !isFiller(w),
  );
  function isFiller(word: string) {
    return filler.has(payeeOf(word));
  }
  if (start < 0) return [];
  const phrases: string[] = [];
  for (let n = 1; n <= 3 && start + n <= words.length; n++) {
    if (changes(words[start + n - 1])) break;
    phrases.push(words.slice(start, start + n).join(' '));
  }
  return phrases.filter((p) => p.length > 3);
}

interface Candidate {
  field: 'description' | 'mcc';
  text: string;
  rows: Known[];
}
type Known = Entry & { categoryId: string };

const conditionsFor = ({ field, text }: Candidate) =>
  JSON.stringify({
    operator: 'AND',
    conditions: [
      field === 'mcc'
        ? { field, operator: 'equals', value: text }
        : { field, operator: 'contains', value: text, caseSensitive: false },
    ],
  });

/** Whether `rows` (newest first) make a dependable rule for one category. */
function verdict(rows: Known[]) {
  if (rows.length < MIN_SUPPORT) return null;
  const { id, agree } = leading(rows.map((r) => r.categoryId));
  if (agree < MIN_SUPPORT || agree / rows.length < MIN_SHARE) return null;
  if (rows.slice(0, 3).some((r) => r.categoryId !== id)) return null;
  if (new Set(rows.map((r) => monthKey(r.date))).size < 2) return null;
  return { categoryId: id, agree, total: rows.length };
}

export function suggestNewRules(
  entries: Entry[],
  rules: RuleFacts[],
  matches: Matches,
  dismissed: (suggestion: NewRule) => boolean = () => false,
): NewRule[] {
  const known = entries
    .filter((e): e is Known => !!e.categoryId && !e.split)
    .sort((a, b) => b.date.getTime() - a.date.getTime());
  const filler = fillerWords(
    known.map((e) => ({
      payee: payeeOf(e.description),
      categoryId: e.categoryId,
    })),
  );

  const candidates = new Map<string, Candidate>();
  const add = (field: Candidate['field'], text: string, row: Known) => {
    const key = `${field}:${text}`;
    const candidate = candidates.get(key) ?? { field, text, rows: [] };
    candidate.rows.push(row);
    candidates.set(key, candidate);
  };
  for (const row of known) {
    for (const phrase of phrasesOf(row.description, filler)) {
      add('description', phrase, row);
    }
    if (row.mcc) add('mcc', row.mcc, row);
  }

  // The widest first: one rule for a whole kind of shop beats one per shop.
  // With the same transactions behind them, two words: one ("casa") could
  // catch strangers later, and a third is often just the town.
  const preference = (text: string) => [2, 0, 1][text.split(' ').length - 1];
  const promising = [...candidates.values()]
    .filter((c) => verdict(c.rows))
    .sort(
      (a, b) =>
        b.rows.length - a.rows.length ||
        preference(a.text) - preference(b.text),
    );

  const existing = new Set(rules.map((r) => conditionsKey(r.conditionsJson)));
  const active = rules.filter((r) => r.enabled && r.categoryId);
  const taken = new Map<string, boolean>();
  const isTaken = (row: Known) => {
    let value = taken.get(row.id);
    if (value === undefined) {
      value = active.some((r) => matches(r.conditionsJson, row));
      taken.set(row.id, value);
    }
    return value;
  };

  const found: NewRule[] = [];
  for (const candidate of promising) {
    if (found.length >= MAX_NEW_RULES) break;
    const open = candidate.rows.filter((r) => !isTaken(r));
    if (open.length < MIN_SUPPORT || open.length < candidate.rows.length / 2) {
      continue;
    }
    const conditionsJson = conditionsFor(candidate);
    if (existing.has(conditionsKey(conditionsJson))) continue;
    // The evaluator has the last word: it may select more than was counted.
    const answers = new Map<string | null, boolean>();
    const selected = known.filter((r) => {
      const asked = candidate.field === 'mcc' ? r.mcc : r.description;
      const answer = answers.get(asked) ?? matches(conditionsJson, r);
      answers.set(asked, answer);
      return answer;
    });
    const judged = verdict(selected);
    if (!judged) continue;
    const suggestion: NewRule = {
      kind: 'rule-new',
      field: candidate.field,
      text: candidate.text,
      conditionsJson,
      ...judged,
    };
    // Turned down: a narrower one may still be welcome.
    if (dismissed(suggestion)) continue;
    found.push(suggestion);
    for (const row of selected) taken.set(row.id, true);
  }
  return found;
}

export function reviewRules(
  entries: Entry[],
  rules: RuleFacts[],
  now: Date,
): RuleChange[] {
  const byRule = new Map<string, Known[]>();
  for (const e of entries) {
    if (!e.ruleId || !e.categoryId || e.split) continue;
    const rows = byRule.get(e.ruleId) ?? [];
    rows.push(e as Known);
    byRule.set(e.ruleId, rows);
  }

  const changes: RuleChange[] = [];
  for (const rule of rules) {
    if (!rule.enabled || !rule.categoryId) continue;
    const since = rule.changedAt ?? rule.createdAt;
    const lastUse =
      rule.lastMatched && rule.lastMatched > since ? rule.lastMatched : since;
    if (now.getTime() - lastUse.getTime() > UNUSED_DAYS * DAY) {
      changes.push({
        kind: 'rule-unused',
        ruleId: rule.id,
        categoryId: null,
        agree: 0,
        total: 0,
      });
      continue;
    }

    const rows = (byRule.get(rule.id) ?? [])
      .filter((r) => !rule.changedAt || r.date >= rule.changedAt)
      .sort((a, b) => b.date.getTime() - a.date.getTime())
      .slice(0, 10);
    const moved = rows.filter((r) => r.categoryId !== rule.categoryId);
    if (
      moved.length >= 3 &&
      moved.length / rows.length >= 0.5 &&
      rows.slice(0, 2).every((r) => r.categoryId !== rule.categoryId)
    ) {
      const to = leading(moved.map((r) => r.categoryId));
      const oneTarget = to.agree / moved.length >= 0.75;
      changes.push({
        kind: oneTarget ? 'rule-category' : 'rule-corrected',
        ruleId: rule.id,
        categoryId: oneTarget ? to.id : null,
        agree: oneTarget ? to.agree : moved.length,
        total: rows.length,
      });
    } else if (
      rule.mode === 'SUGGEST' &&
      rows.length >= MIN_SUPPORT + 1 &&
      moved.length === 0
    ) {
      changes.push({
        kind: 'rule-automatic',
        ruleId: rule.id,
        categoryId: null,
        agree: rows.length,
        total: rows.length,
      });
    }
  }
  return changes;
}
