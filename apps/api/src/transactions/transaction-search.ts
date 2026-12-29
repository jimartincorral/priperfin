import { fromCents, toCents, type Day } from '../monthly-balances/ledger';

/**
 * Looking for transactions in every year at once, and what they come to.
 * Every word has to be found somewhere in a transaction, in any order: in its
 * text or category, as its amount, or as its year.
 */

export interface SearchCategory {
  name: string;
  icon: string;
  /** Set when it is a subcategory: the top-level one it belongs to. */
  parentName: string | null;
}

export interface SearchPart {
  amount: number;
  description: string | null;
  category: SearchCategory | null;
  exceptional: boolean;
}

export interface SearchRow {
  id: string;
  day: Day;
  amount: number;
  description: string;
  /** What it is shown as. */
  title: string;
  notes: string | null;
  merchant: string | null;
  /** The other party's bank account. */
  iban: string | null;
  category: SearchCategory | null;
  accountName: string | null;
  pending: boolean;
  /** Where it went when it is not simply spent or earned. */
  kind: 'transfer' | 'investment' | 'loan' | null;
  /** What of a loan payment paid off the debt. */
  debtPart: number | null;
  exceptional: boolean;
  parts: SearchPart[];
}

export interface FoundTransaction {
  id: string;
  day: Day;
  amount: number;
  /** What of `amount` was looked for: less when only some parts match. */
  matched: number;
  description: string;
  title: string;
  notes: string | null;
  category: SearchCategory | null;
  /** What was found is split over several categories. */
  split: boolean;
  accountName: string | null;
  pending: boolean;
  kind: SearchRow['kind'];
  /** What was found of it is, or a part of that. */
  exceptional: boolean;
}

export interface YearFound {
  year: number;
  count: number;
  paid: number;
  received: number;
}

export interface SearchResult {
  count: number;
  /** Transfers between the user's own accounts are found but add up to nothing. */
  transfers: number;
  paid: number;
  received: number;
  /** What of that paid off a loan or went into an investment. */
  notSpending: number;
  first: Day | null;
  last: Day | null;
  /** The latest first, with the empty ones in between. */
  years: YearFound[];
  /** How many there are in the year asked for, or in all. */
  listed: number;
  transactions: FoundTransaction[];
}

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const IBAN = /^[a-z]{2}\d{2}[a-z0-9]{4,30}$/;

interface Word {
  word: string;
  in: (text: string) => boolean;
  /** The start of an amount written with two decimals, "45.9". */
  amount: string | null;
  year: string | null;
  /** It could be (the start of) a bank account number. */
  iban: boolean;
}

/** "1.234,5", "1,234.5" and "1234.5" are the same; "45" is any 45 and cents. */
function amountStart(word: string): string | null {
  const [, whole, cents] = /^(.*?)(?:[.,](\d{0,2}))?$/.exec(word)!;
  if (!/^(0|[1-9]\d*|[1-9]\d{0,2}([.,]\d{3})+)$/.test(whole)) return null;
  return `${Number(whole.replace(/[.,]/g, ''))}.${cents ?? ''}`;
}

function wordOf(word: string): Word {
  const digits = /^\d+$/.test(word);
  // 64 is not in 1640, but the last four of a long card number are
  const number = digits
    ? new RegExp(
        word.length < 4
          ? `(?<!\\d)${word}(?!\\d)`
          : `(?<!\\d)${word}|${word}(?!\\d)`,
      )
    : null;
  return {
    word,
    in: (text) => (number ? number.test(text) : text.includes(word)),
    amount: amountStart(word.replace(/^[-+\u2212]/, '')),
    year: /^(19|20)\d\d$/.test(word) ? word : null,
    iban: IBAN.test(word),
  };
}

/** What is looked for, one by one. Nothing at all when that is empty. */
export function wordsOf(query: string): Word[] {
  const text = plain(query).replace(/[€$£]/g, ' ').trim();
  const grouped = /^[a-z]{2}\d{2}(?=.*\d)( [a-z0-9]{4})+( [a-z0-9]{1,3})?$/;
  // An account number the way banks print it is one word
  return (grouped.test(text) ? [text.replace(/ /g, '')] : text.split(/\s+/))
    .filter(Boolean)
    .map(wordOf);
}

const categoryText = (c: SearchCategory | null) =>
  c ? `${c.parentName ?? ''} ${c.name}` : '';
const hasAmount = (word: Word, amount: number) =>
  word.amount !== null && Math.abs(amount).toFixed(2).startsWith(word.amount);

/** The amounts in it that were looked for: its parts when it is split. */
export function matchedParts(row: SearchRow, words: Word[]): SearchPart[] {
  const text = plain(
    [row.title, row.description, row.merchant, row.notes]
      .filter(Boolean)
      .join('\n'),
  );
  const iban = plain(row.iban ?? '');
  const inWhole = (w: Word) =>
    w.in(text) ||
    hasAmount(w, row.amount) ||
    row.day.slice(0, 4) === w.year ||
    (w.iban && iban.startsWith(w.word));
  const left = words.filter((w) => !inWhole(w));
  const parts = row.parts.length
    ? row.parts
    : [
        {
          amount: row.amount,
          description: null,
          category: row.category,
          exceptional: row.exceptional,
        },
      ];
  if (!left.length) return parts;
  return parts.filter((p) => {
    const own = plain(`${p.description ?? ''}\n${categoryText(p.category)}`);
    return left.every((w) => w.in(own) || hasAmount(w, p.amount));
  });
}

const sum = (amounts: number[]) =>
  amounts.reduce((total, amount) => total + toCents(amount), 0);

/** All of them, what they come to by year, and the latest `limit` to show. */
export function search(
  rows: SearchRow[],
  query: string,
  {
    year,
    limit,
    exceptional = false,
  }: { year?: number; limit: number; exceptional?: boolean },
): SearchResult {
  const words = wordsOf(query);
  const found = (words.length || exceptional ? rows : [])
    .map((row) => ({
      row,
      // One that became a transfer says nothing about spending any more
      parts: matchedParts(row, words).filter(
        (p) => !exceptional || (p.exceptional && row.kind !== 'transfer'),
      ),
    }))
    .filter(({ parts }) => parts.length)
    .map(({ row, parts }) => ({
      row,
      parts,
      amounts: parts.map((p) => p.amount),
    }))
    .sort((a, b) =>
      a.row.day < b.row.day ? 1 : a.row.day > b.row.day ? -1 : 0,
    );

  const years = new Map<number, YearFound>();
  let transfers = 0;
  let kept = 0;
  for (const { row, amounts } of found) {
    const y = Number(row.day.slice(0, 4));
    const entry = years.get(y) ?? { year: y, count: 0, paid: 0, received: 0 };
    years.set(y, entry);
    entry.count++;
    if (row.kind === 'transfer') {
      transfers++;
      continue;
    }
    for (const amount of amounts) {
      if (amount < 0) entry.paid -= toCents(amount);
      else entry.received += toCents(amount);
    }
    if (row.kind === 'investment') kept -= sum(amounts);
    else if (row.kind === 'loan') kept -= toCents(row.debtPart ?? 0);
  }

  const all = [...years.values()];
  const last = found[0]?.row.day ?? null;
  const first = found.at(-1)?.row.day ?? null;
  const listed = year ? (years.get(year)?.count ?? 0) : found.length;
  return {
    count: found.length,
    transfers,
    paid: fromCents(all.reduce((total, y) => total + y.paid, 0)),
    received: fromCents(all.reduce((total, y) => total + y.received, 0)),
    notSpending: fromCents(kept),
    first,
    last,
    years: first && last ? withGaps(years, first, last) : [],
    listed,
    transactions: found
      .filter(({ row }) => !year || Number(row.day.slice(0, 4)) === year)
      .slice(0, limit)
      .map(({ row, parts, amounts }) => ({
        id: row.id,
        day: row.day,
        amount: row.amount,
        matched: fromCents(sum(amounts)),
        description: row.description,
        title: row.title,
        notes: row.notes,
        ...categoryOf(parts),
        accountName: row.accountName,
        pending: row.pending,
        kind: row.kind,
        exceptional:
          row.kind !== 'transfer' && parts.some((p) => p.exceptional),
      })),
  };
}

/** Of what was found, which for a split transaction is not its own. */
function categoryOf(parts: SearchPart[]) {
  const split = new Set(parts.map((p) => categoryText(p.category))).size > 1;
  return { category: split ? null : parts[0].category, split };
}

function withGaps(years: Map<number, YearFound>, first: Day, last: Day) {
  const from = Number(first.slice(0, 4));
  const to = Number(last.slice(0, 4));
  return Array.from({ length: to - from + 1 }, (_, i) => {
    const year = to - i;
    const found = years.get(year);
    return {
      year,
      count: found?.count ?? 0,
      paid: fromCents(found?.paid ?? 0),
      received: fromCents(found?.received ?? 0),
    };
  });
}
