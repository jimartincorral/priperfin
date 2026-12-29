/**
 * Payments that are probably from one place, though the bank writes it in
 * more than one way: the same shop in several towns, or one account whose
 * text changes. Pure functions; nothing here knows any shop or town.
 */
import { containsPhrase, PayeeBook, plainText } from './payee-names';

/** Payments with the same text from the same account. */
export interface TextUse {
  description: string;
  iban: string | null;
  payments: number;
  /** The category most of them are in. */
  category: string | null;
}

export interface NameSuggestion {
  kind: 'payee-new';
  name: string;
  words: string[];
  ibans: string[];
  payments: number;
  /** How it is written now, the most used first. */
  shown: string[];
}

export const nameKey = (s: Pick<NameSuggestion, 'words' | 'ibans'>) =>
  `payee-new|${s.words[0] ?? s.ibans[0]}`;

/** Whether a payment is one of those a suggestion is about. */
export const isOf = (
  { words, ibans }: Pick<NameSuggestion, 'words' | 'ibans'>,
  { description, iban }: { description: string; iban?: string | null },
) =>
  (!!iban && ibans.includes(iban)) ||
  words.some((w) => containsPhrase(plainText(description), w));

/** Fewer payments than this are not worth a question. */
const FEW = 3;
const AT_MOST = 8;
/** Only words as short as this ("la", "el", "bar") are no name. */
const SHORT = 3;

interface Row extends TextUse {
  plain: string;
  key: string;
  words: string[];
  name: string;
}

const count = (rows: Row[]) => rows.reduce((n, r) => n + r.payments, 0);

/** The words all of them start with. */
function sharedStart(lists: string[][]): string[] {
  const [first, ...rest] = lists;
  let n = first.length;
  for (const words of rest) {
    let i = 0;
    while (i < n && words[i] === first[i]) i++;
    n = i;
  }
  return first.slice(0, n);
}

/** Different names as they are shown now, the most used first. */
function shownNames(rows: Row[]): string[] {
  const uses = new Map<string, number>();
  for (const r of rows) uses.set(r.name, (uses.get(r.name) ?? 0) + r.payments);
  return [...uses].sort((a, b) => b[1] - a[1]).map(([name]) => name);
}

/** As the most used of them writes these words. */
function writtenAs(phrase: string, rows: Row[]): string {
  const [name] = shownNames(rows);
  const words = name.split(/\s+/);
  for (let n = 1; n <= words.length; n++) {
    const start = words.slice(0, n).join(' ');
    if (plainText(start) === phrase) return start.replace(/[\s,:;/-]+$/, '');
  }
  return name;
}

/** Of what is known, nearly all in one category. */
function oneKind(rows: Row[]): boolean {
  const uses = new Map<string, number>();
  let all = 0;
  for (const { category, payments } of rows) {
    if (!category) continue;
    uses.set(category, (uses.get(category) ?? 0) + payments);
    all += payments;
  }
  return !all || Math.max(...uses.values()) / all >= 0.8;
}

export function suggestNames(
  uses: TextUse[],
  book: PayeeBook,
  turnedDown: (key: string) => boolean = () => false,
  most = AT_MOST,
): NameSuggestion[] {
  const rows: Row[] = uses.flatMap((u) => {
    if (book.named(u)) return [];
    const name = book.tidied(u);
    const { key } = book.shown(u);
    const words = key.split(' ');
    return [{ ...u, plain: plainText(u.description), key, words, name }];
  });
  const found: NameSuggestion[] = [];
  const taken = new Set<Row>();
  const add = (
    words: string[],
    ibans: string[],
    name: string,
    covered: Row[],
  ) => {
    const s: NameSuggestion = {
      kind: 'payee-new',
      name,
      words,
      ibans,
      payments: count(covered),
      shown: shownNames(covered),
    };
    if (turnedDown(nameKey(s))) return;
    covered.forEach((r) => taken.add(r));
    found.push(s);
  };

  // One account under several names. A payment service has one account for
  // many shops, so the names need to have a word in common.
  const byIban = new Map<string, Row[]>();
  for (const r of rows) {
    if (!r.iban) continue;
    byIban.set(r.iban, [...(byIban.get(r.iban) ?? []), r]);
  }
  for (const [iban, list] of byIban) {
    if (new Set(list.map((r) => r.key)).size < 2 || count(list) < FEW) continue;
    const [first, ...rest] = list;
    const common = first.words.filter(
      (w) => w.length > 2 && rest.every((r) => r.words.includes(w)),
    );
    if (common.length) add([], [iban], shownNames(list)[0], list);
  }

  // The same first words, and then a place: words that come after other names
  // as well. "Farmacia Lopez" and "Farmacia Central" stay two.
  const after = new Map<string, Set<string>>();
  for (const { words } of rows) {
    for (const word of words.slice(1)) {
      after.set(word, (after.get(word) ?? new Set()).add(words[0]));
    }
  }
  const byFirst = new Map<string, Row[]>();
  for (const r of rows) {
    if (taken.has(r) || r.key === '') continue;
    byFirst.set(r.words[0], [...(byFirst.get(r.words[0]) ?? []), r]);
  }
  for (const list of byFirst.values()) {
    if (new Set(list.map((r) => r.key)).size < 2 || count(list) < FEW) continue;
    const start = sharedStart(list.map((r) => r.words));
    // The longest phrase that is a name on its own
    for (let n = start.length; n > 0; n--) {
      const words = start.slice(0, n);
      const phrase = words.join(' ');
      if (!words.some((w) => w.length > SHORT)) break;
      const covered = rows.filter((r) => containsPhrase(r.plain, phrase));
      const placed = list.filter((r) =>
        r.words.slice(n).every((w) => (after.get(w)?.size ?? 0) > 1),
      );
      if (
        count(placed) >= count(covered) * (2 / 3) &&
        new Set(placed.map((r) => r.key)).size > 1 &&
        !covered.some((r) => taken.has(r)) &&
        oneKind(covered)
      ) {
        add([phrase], [], writtenAs(phrase, covered), covered);
        break;
      }
    }
  }
  return found.sort((a, b) => b.payments - a.payments).slice(0, most);
}
