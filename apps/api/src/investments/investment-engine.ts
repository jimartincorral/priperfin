/**
 * What an investment is worth and how much of it is the user's own money.
 *
 * Nobody tells PriPerFin the worth, so the user types it in now and then. From
 * there on, what is put in or taken out moves it, until the next figure.
 */
import { fromCents, toCents, type Day } from '../monthly-balances/ledger';
import { remember } from '../remember';

export interface InvestmentFacts {
  /** Own money put in that no transaction shows. */
  openingAmount: number;
  /** The day of it; null: before anything recorded. */
  openingDay: Day | null;
  /** The worth at the end of a day, as typed in. */
  values: Array<{ day: Day; value: number }>;
  /** What went in (positive) and came out (negative). */
  moves: Array<{ day: Day; amount: number }>;
}

/** Works in whole cents. */
export class InvestmentHistory {
  private readonly values: Array<{ day: Day; cents: number }>;
  private readonly moves: Array<{ day: Day; cents: number }>;

  constructor(private readonly facts: InvestmentFacts) {
    this.values = facts.values
      .map((v) => ({ day: v.day, cents: toCents(v.value) }))
      .sort((a, b) => a.day.localeCompare(b.day));
    this.moves = facts.moves.map((m) => ({
      day: m.day,
      cents: toCents(m.amount),
    }));
  }

  /** Own money in it at the end of `day`: put in, less taken out. */
  putIn(day: Day): number {
    const { openingAmount, openingDay } = this.facts;
    const opening =
      openingDay === null || openingDay <= day ? toCents(openingAmount) : 0;
    return opening + this.moved('', day);
  }

  /**
   * The worth at the end of `day`. A figure typed in for a day holds what
   * moved on that day already. Before the first one there is nothing better
   * than what was put in.
   */
  worth(day: Day): number {
    const last = this.lastValue(day);
    const worth = last
      ? last.cents + this.moved(last.day, day)
      : this.putIn(day);
    // Sold for more than the last figure: nothing is left, not less than that.
    return Math.max(0, worth);
  }

  /** The figure `worth(day)` starts from. */
  lastValue(day: Day): { day: Day; cents: number } | null {
    let found: { day: Day; cents: number } | null = null;
    for (const value of this.values) {
      if (value.day > day) break;
      found = value;
    }
    return found;
  }

  /** The first day anything is known about it, if any. */
  get firstDay(): Day | null {
    const days = [
      ...(this.facts.openingAmount && this.facts.openingDay
        ? [this.facts.openingDay]
        : []),
      ...this.values.map((v) => v.day),
      ...this.moves.map((m) => m.day),
    ].sort();
    return days[0] ?? null;
  }

  /** What moved after `after`, up to and including `until`. */
  private moved(after: Day, until: Day): number {
    return this.moves.reduce(
      (sum, m) => (m.day > after && m.day <= until ? sum + m.cents : sum),
      0,
    );
  }
}

/** How it stands on a day, for the screen. */
export function standing(facts: InvestmentFacts, day: Day) {
  const history = new InvestmentHistory(facts);
  const worth = history.worth(day);
  const putIn = history.putIn(day);
  return {
    worth: fromCents(worth),
    putIn: fromCents(putIn),
    gain: fromCents(worth - putIn),
    /** Gain for each unit of own money in it; null when there is none left. */
    gainRate: putIn > 0 ? (worth - putIn) / putIn : null,
    valuedOn: history.lastValue(day)?.day ?? null,
  };
}

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** Words long enough to tell one name from another. */
export const words = remember(
  (text): ReadonlySet<string> =>
    new Set(plain(text).match(/[a-z]{4,}|[a-z]{2}[a-z0-9]{9}\d/g) ?? []),
);

/** An ISIN: two letters, nine letters or digits, and a check digit. */
const ISIN = /\b[a-z]{2}[a-z0-9]{9}\d\b/g;

/** What a payment says, without the numbers that change every time. */
export const wording = remember((text) =>
  plain(text)
    .replace(/[^a-z]+/g, ' ')
    .trim(),
);

/**
 * Whether a payment looks like one into (or out of) an investment: it names
 * the fund's ISIN, it has most of the words of its name, or it reads the same
 * as one the user already said was. For many payments at once: what is the
 * same for all of them is worked out only once.
 */
export function likeness(
  name: string,
  known: string[] = [],
): (text: string) => boolean {
  const codes: string[] = plain(name).match(ISIN) ?? [];
  const wanted = [...words(name)].filter((w) => !codes.includes(w));
  const before = new Set(known.map(wording));
  return (text) => {
    if (codes.length) {
      const said = plain(text);
      if (codes.some((code) => said.includes(code))) return true;
    }
    // One bare word, such as "transfer", says nothing.
    const read = wording(text);
    if (before.has(read) && words(read).size >= 2) return true;

    if (wanted.length < 2) return false;
    const has = words(text);
    const shared = wanted.filter((w) => has.has(w)).length;
    return shared >= 2 && shared * 2 >= wanted.length;
  };
}

export const looksLike = (name: string, text: string, known: string[] = []) =>
  likeness(name, known)(text);
