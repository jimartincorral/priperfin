import { normalizePayee, payeeName } from '../recurring/recurring-engine';

/**
 * What the user's own past choices say about a transaction. Pure functions:
 * nothing here knows any shop or any language. A word means a category only
 * when the transactions carrying it ended up there.
 */

const remembered = new Map<string, string>();

/** `normalizePayee`, kept for the many times the same text comes by. */
export function payeeOf(description: string): string {
  let payee = remembered.get(description);
  if (payee === undefined) {
    if (remembered.size >= 20_000) remembered.clear();
    payee = normalizePayee(description);
    remembered.set(description, payee);
  }
  return payee;
}

export interface Entry {
  id: string;
  date: Date;
  /** Signed: negative is money going out. */
  amount: number;
  description: string;
  iban: string | null;
  mcc: string | null;
  categoryId: string | null;
  /** The rule that matched it when it came in. */
  ruleId: string | null;
  /** Divided over several categories, so it says nothing about one. */
  split: boolean;
}

/** Why a category is suggested, for the user to judge it by. */
export interface Reason {
  kind: 'payee' | 'iban' | 'words' | 'mcc' | 'rule' | 'named';
  /** The payee, account, words, merchant category code, rule or name it rests
   * on. */
  text: string;
  /** Of the last `total` times, `agree` went to this category. */
  agree: number;
  total: number;
}

export interface Prediction {
  categoryId: string;
  because: Reason;
}

interface Need {
  /** Choices looked at, newest first: what someone does now is what counts. */
  window: number;
  agree: number;
  share: number;
}

const NEEDS: Record<'payee' | 'iban' | 'words' | 'mcc', Need> = {
  payee: { window: 12, agree: 2, share: 0.8 },
  iban: { window: 12, agree: 2, share: 0.8 },
  words: { window: 20, agree: 3, share: 0.9 },
  mcc: { window: 30, agree: 5, share: 0.9 },
};

/** After a change of mind, this many equal choices in a row are enough. */
const CHANGED_MIND = 3;

/** The category most of `choices` (newest first) went to, and how many did. */
export function leading(choices: string[]): { id: string; agree: number } {
  const counts = new Map<string, number>();
  for (const id of choices) counts.set(id, (counts.get(id) ?? 0) + 1);
  let best = { id: choices[0], agree: 0 };
  for (const [id, agree] of counts) {
    if (agree > best.agree) best = { id, agree };
  }
  return best;
}

function decide(choices: string[] | undefined, need: Need) {
  if (!choices?.length) return null;
  const recent = choices.slice(0, need.window);
  const best = leading(recent);
  if (best.agree >= need.agree && best.agree / recent.length >= need.share) {
    return { categoryId: best.id, agree: best.agree, total: recent.length };
  }
  const last = recent.slice(0, CHANGED_MIND);
  if (last.length === CHANGED_MIND && last.every((id) => id === last[0])) {
    return { categoryId: last[0], agree: last.length, total: last.length };
  }
  return null;
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/**
 * The words banks put in front of everything ("compra", "card payment",
 * "recibo"): on many different payees, and either on a large part of all of
 * them or without leaning to one category.
 */
export function fillerWords(
  rows: { payee: string; categoryId: string }[],
): Set<string> {
  const payeesWith = new Map<string, Set<string>>();
  const choices = new Map<string, string[]>();
  const payees = new Set<string>();
  for (const { payee, categoryId } of rows) {
    payees.add(payee);
    for (const word of new Set(payee.split(' '))) {
      const set = payeesWith.get(word) ?? new Set<string>();
      set.add(payee);
      payeesWith.set(word, set);
      push(choices, word, categoryId);
    }
  }
  const filler = new Set<string>();
  for (const [word, set] of payeesWith) {
    if (set.size < 4) continue;
    const spread = set.size / payees.size;
    const all = choices.get(word)!;
    const mixed = leading(all).agree / all.length < 0.7;
    if (spread > 0.25 || (mixed && spread > 0.05)) filler.add(word);
  }
  return filler;
}

/**
 * The first one, two and three words that name the payee, longest first. They
 * always start at the first word that is not filler: "taxi madrid" can stand
 * for "taxi", never for "madrid".
 */
export function leadingPhrases(words: string[], filler: Set<string>) {
  const start = words.findIndex((w) => !filler.has(w) && w.length > 2);
  if (start < 0) return [];
  const phrases: string[] = [];
  for (let n = Math.min(3, words.length - start); n > 0; n--) {
    phrases.push(words.slice(start, start + n).join(' '));
  }
  return phrases.filter((p) => p.length > 3);
}

/** A description from the payee on: "COMPRA TARJ. 5402 BAR PEPE" is "BAR PEPE". */
export function payeeLabel(description: string, filler: Set<string>): string {
  const words = description.trim().split(/\s+/);
  const start = words.findIndex((w) => {
    const plain = payeeOf(w);
    return (
      plain.length > 2 &&
      (plain.match(/\d/g) ?? []).length < 2 &&
      !plain.split(' ').every((p) => filler.has(p))
    );
  });
  return payeeName(words.slice(Math.max(0, start)).join(' '));
}

export class History {
  private byPayee = new Map<string, string[]>();
  private byIban = new Map<string, string[]>();
  private byWords = new Map<string, string[]>();
  private byMcc = new Map<string, string[]>();
  readonly filler: Set<string>;

  /** `entries` in any order; only the categorised, undivided ones count. */
  constructor(entries: Entry[]) {
    const known = entries
      .filter((e) => e.categoryId && !e.split)
      .sort((a, b) => b.date.getTime() - a.date.getTime())
      .map((e) => ({
        ...e,
        categoryId: e.categoryId!,
        payee: payeeOf(e.description),
      }));
    this.filler = fillerWords(known);
    for (const e of known) {
      const way = e.amount < 0 ? '-' : '+';
      push(this.byPayee, way + e.payee, e.categoryId);
      if (e.iban) push(this.byIban, way + e.iban, e.categoryId);
      if (e.mcc) push(this.byMcc, way + e.mcc, e.categoryId);
      for (const phrase of leadingPhrases(e.payee.split(' '), this.filler)) {
        push(this.byWords, way + phrase, e.categoryId);
      }
    }
  }

  /** The most specific thing known about it decides; null when unsure. */
  predict(entry: Entry): Prediction | null {
    const payee = payeeOf(entry.description);
    const way = entry.amount < 0 ? '-' : '+';
    const back = way === '-' ? '+' : '-';
    const found = (
      kind: 'payee' | 'iban' | 'words' | 'mcc',
      text: string,
      choices: string[] | undefined,
    ): Prediction | null => {
      const decision = decide(choices, NEEDS[kind]);
      if (!decision) return null;
      const { categoryId, agree, total } = decision;
      return { categoryId, because: { kind, text, agree, total } };
    };

    const known = this.byPayee.get(way + payee);
    const exact =
      found('payee', payee, known) ??
      (entry.iban
        ? found('iban', entry.iban, this.byIban.get(way + entry.iban))
        : null) ??
      // A refund goes where the purchase went.
      (known ? null : found('payee', payee, this.byPayee.get(back + payee)));
    if (exact) return exact;
    // The user files this very payee under different categories: what similar
    // payees do cannot settle that.
    if (known && known.length >= NEEDS.payee.window / 2) return null;

    for (const phrase of leadingPhrases(payee.split(' '), this.filler)) {
      const byWords = found('words', phrase, this.byWords.get(way + phrase));
      if (byWords) return byWords;
    }
    return entry.mcc
      ? found('mcc', entry.mcc, this.byMcc.get(way + entry.mcc))
      : null;
  }
}
