/**
 * What to call who was paid, or who paid. Pure functions. The bank's text is
 * never changed: a name is only how it is shown. One the user gave comes
 * first; without one, the text less what the bank puts around the name.
 *
 * No word lists: every bank and language has its own wording, so what is
 * wording and what is a name comes from the payments themselves.
 */
import { MONTH_NAMES, payeeName } from '../recurring/recurring-engine';

/** A name the user gave, and what tells its payments. */
export interface Named {
  id: string;
  name: string;
  /** Phrases, as `plainText` leaves them, that are in the bank's text. */
  words: string[];
  /** The other party's bank accounts. */
  ibans: string[];
  category: { id: string; type: string } | null;
}

export interface Source {
  description: string;
  iban?: string | null;
  /** Typed in by the user, so it is a name already. */
  byHand?: boolean;
  /** Between the user's own accounts, or cash: paid to nobody. */
  own?: boolean;
}

export interface Shown {
  /** Of the name the user gave; null without one. */
  id: string | null;
  /** The same for all payments that show the same name when `id` is null. */
  key: string;
  name: string;
}

// ---- Text down to words ----

/** A reference, a card number or a date: different every time. */
const isCode = (word: string) =>
  (word.match(/\d/g) ?? []).length > 1 || /^\d$|^x{2,}\d?$/.test(word);

const lettersOnly = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

const remembered = new Map<string, string>();

/**
 * A text down to the words that stay the same from one payment to the next:
 * no accents, punctuation, references or month names. Unlike `normalizePayee`
 * it keeps single letters, which are all there is of "H&M".
 */
export function plainText(text: string): string {
  let plain = remembered.get(text);
  if (plain === undefined) {
    if (remembered.size >= 20_000) remembered.clear();
    plain = lettersOnly(text)
      .split(' ')
      .filter((w) => w && !isCode(w) && !MONTH_NAMES.has(w))
      .join(' ');
    remembered.set(text, plain);
  }
  return plain;
}

const wordsOf = (text: string) => plainText(text).split(' ').filter(Boolean);

export const containsPhrase = (text: string, phrase: string) =>
  ` ${text} `.includes(` ${phrase} `);

// ---- The bank's wording ----

/** Words that come before (or after) names, and what may follow each. */
export type Wording = Map<string, Wording>;
export interface BankWording {
  before: Wording;
  after: Wording;
}
export const NO_WORDING: BankWording = { before: new Map(), after: new Map() };

interface Text {
  words: string[];
  category: string | null;
}

/** At least so many different names have to go with a word of the bank's. */
const MANY = 4;
/** Of all names. In front, a word as short as "la" or "bar" can well be part
 * of one, so it has to be on far more. */
const SHARE = 0.04;
const LARGE_SHARE = 0.25;
const SHORT = 3;
/** With fewer different texts, a large share of them says nothing. */
const ENOUGH = 20;
/** Of the categories a word goes with: more, and it says what is bought. */
const ONE_KIND = 0.7;

function isWording(list: Text[], all: number, short: boolean): boolean {
  if (list.length < MANY) return false;
  const share = list.length / all;
  const known = list.flatMap((t) => t.category ?? []);
  // "Mercadona" is in front of many towns, but always groceries; "compra" is
  // in front of anything.
  if (known.length < MANY) return share >= LARGE_SHARE && all >= ENOUGH;
  const counts = new Map<string, number>();
  for (const c of known) counts.set(c, (counts.get(c) ?? 0) + 1);
  if (Math.max(...counts.values()) / known.length >= ONE_KIND) return false;
  return share >= (short ? LARGE_SHARE : SHARE);
}

function wordingOf(texts: Text[], inFront: boolean): Wording {
  const byFirst = new Map<string, Text[]>();
  for (const { words, category } of texts) {
    // Nothing left to be the name
    if (words.length < 2) continue;
    const [first, ...rest] = words;
    const list = byFirst.get(first) ?? [];
    list.push({ words: rest, category });
    byFirst.set(first, list);
  }
  const wording: Wording = new Map();
  for (const [word, list] of byFirst) {
    if (isWording(list, texts.length, inFront && word.length <= SHORT)) {
      wording.set(word, wordingOf(list, inFront));
    }
  }
  return wording;
}

/** What a bank writes around names, from its texts and their categories. */
export function bankWording(
  texts: { description: string; category: string | null }[],
): BankWording {
  // One payee counts once, however often the reference in its text changes
  const payees = new Map<string, string | null>();
  for (const { description, category } of texts) {
    const payee = plainText(description);
    if (payee) payees.set(payee, payees.get(payee) ?? category);
  }
  const all = [...payees].map(([payee, category]) => ({
    words: payee.split(' '),
    category,
  }));
  return {
    before: wordingOf(all, true),
    after: wordingOf(
      all.map((t) => ({ ...t, words: [...t.words].reverse() })),
      false,
    ),
  };
}

// ---- A tidy name ----

interface Token {
  text: string;
  /** What `plainText` keeps of it; nothing for a month or a dash. */
  words: string[];
}

/** How many of the tokens are wording, from the first on. */
function wordingLength(tokens: Token[], wording: Wording): number {
  let end = 0;
  let node: Wording | undefined = wording;
  for (const [i, { words }] of tokens.entries()) {
    if (!words.length) continue;
    for (const word of words) node = node?.get(word);
    if (!node) break;
    end = i + 1;
  }
  return end;
}

/** "PANADERIA DE LA ABUELA SL" is "Panaderia de la Abuela SL". */
function cased(words: string[]): string[] {
  if (/\p{Ll}/u.test(words.join(' '))) return words;
  return words.map((word, i) => {
    const inside = i > 0 && i < words.length - 1;
    const letters = lettersOnly(word).replace(/[^\p{L}]/gu, '');
    // Initials: BP, KFC, SL
    if (letters.length <= 4 && !/[aeiouy]/.test(letters)) return word;
    if (/^(\p{L}\.)+\p{L}?$/u.test(word)) return word;
    if (word.length <= 2) {
      if (inside) return word.toLowerCase();
      if (i > 0) return word;
    }
    return word
      .toLowerCase()
      .replace(
        /(^|[-(/&])(\p{L})/gu,
        (_, before: string, letter: string) => before + letter.toUpperCase(),
      );
  });
}

export function tidyName(description: string, bank: BankWording): string {
  let tokens: Token[] = description
    .trim()
    .split(/[\s*#|_]+/)
    .filter((text) => text && !isCode(text.toLowerCase()))
    .map((text) => ({ text, words: wordsOf(text) }));
  // Whatever is left over is the name, so something has to be
  const front = tokens.slice(wordingLength(tokens, bank.before));
  if (front.length) tokens = front;
  const back = [...tokens]
    .reverse()
    .map((t) => ({ ...t, words: [...t.words].reverse() }));
  const start = tokens.slice(
    0,
    tokens.length - wordingLength(back, bank.after),
  );
  if (start.length) tokens = start;

  const said = (t: Token) => /[\p{L}\p{N}]/u.test(t.text);
  while (tokens.length && !said(tokens[0])) tokens.shift();
  while (tokens.length && !said(tokens[tokens.length - 1])) tokens.pop();
  const words = tokens.length
    ? tokens.map((t) => t.text)
    : payeeName(description).split(/\s+/);
  return cased(words)
    .join(' ')
    .replace(/^[\s.,:;/-]+|[\s,:;/-]+$/g, '')
    .slice(0, 80);
}

/** What of a transaction says who it was with. */
export interface SourceRow {
  description: string;
  counterpartyIban?: string | null;
  externalId?: string | null;
  transferId?: string | null;
  cashKey?: string | null;
}
export const SOURCE_SELECT = {
  description: true,
  counterpartyIban: true,
  externalId: true,
  transferId: true,
  cashKey: true,
} as const;

/** A transaction with what it is called, and which name or key that is. */
export const calledIn = <T extends SourceRow>(book: PayeeBook, row: T) => {
  const { id, key, name } = book.shown(sourceOf(row));
  return { ...row, title: name, payeeId: id, payeeKey: key };
};

export const sourceOf = (row: SourceRow): Source => ({
  description: row.description,
  iban: row.counterpartyIban,
  // Only what was imported or synced has an id of its own there
  byHand: !row.externalId,
  own: !!(row.transferId || row.cashKey),
});

// ---- Names for payments ----

export const keyOf = (name: string) =>
  plainText(name) || lettersOnly(name) || name.trim().toLowerCase();

export class PayeeBook {
  private readonly byIban = new Map<string, Named>();
  /** The longest first: "super sol gas" is not "super sol". */
  private readonly byWords: { words: string; payee: Named }[];
  private readonly remembered = new Map<string, Shown>();

  constructor(
    readonly payees: Named[],
    private readonly bank: BankWording = NO_WORDING,
    /** Whether what has no name yet is shown tidied. */
    readonly tidy = true,
  ) {
    for (const payee of payees) {
      for (const iban of payee.ibans) this.byIban.set(iban, payee);
    }
    this.byWords = payees
      .flatMap((payee) => payee.words.map((words) => ({ words, payee })))
      .sort(
        (a, b) =>
          b.words.length - a.words.length || a.words.localeCompare(b.words),
      );
  }

  named({ description, iban, own }: Source): Named | null {
    if (own) return null;
    const known = iban ? this.byIban.get(iban) : undefined;
    if (known) return known;
    if (!this.byWords.length) return null;
    const text = plainText(description);
    return (
      this.byWords.find(({ words }) => containsPhrase(text, words))?.payee ??
      null
    );
  }

  shown(source: Source): Shown {
    const { description, iban, byHand, own } = source;
    const at = `${own ? 1 : 0}${byHand ? 1 : 0}${iban ?? ''}|${description}`;
    let shown = this.remembered.get(at);
    if (!shown) {
      const payee = this.named(source);
      const tidied = this.tidied(source);
      shown = {
        id: payee?.id ?? null,
        key: own ? '' : keyOf(tidied),
        name: payee?.name ?? (this.tidy ? tidied : description),
      };
      this.remembered.set(at, shown);
    }
    return shown;
  }

  /** Its name without one from the user, also when tidying is switched off. */
  tidied({ description, byHand }: Source): string {
    return byHand ? description : tidyName(description, this.bank);
  }

  /** What the user said payments from there are. */
  categoryFor(source: Source, amount: number): string | null {
    const category = this.named(source)?.category;
    // A refund goes where the purchase went; what is paid is never income
    return category && (category.type !== 'INCOME' || amount > 0)
      ? category.id
      : null;
  }
}
