import type { RulePartKind } from '../generated/client';

/**
 * Dividing a payment the way a rule says: fixed amounts, percentages of the
 * whole, and one part that takes what is left, so the sum is always right.
 * Pure functions, in whole cents.
 */

export interface RulePartFacts {
  kind: RulePartKind;
  /** Positive: money for AMOUNT, per cent for PERCENT, null for REST. */
  value: number | null;
  categoryId: string | null;
  costObjectId: string | null;
  description: string | null;
}

export interface SplitFacts {
  /** Signed, as the payment is. */
  amount: number;
  categoryId: string | null;
  costObjectId: string | null;
  description: string | null;
}

export const MOST_PARTS = 10;

const cents = (amount: number) => Math.round(amount * 100);
/** Away from zero in the middle, whatever the sign. */
const percentOf = (whole: number, percent: number) =>
  Math.round((whole * percent) / 100 + 1e-9);

/** What is wrong with the parts of a rule, for the user to read; else null. */
export function problemOf(
  parts: Pick<RulePartFacts, 'kind' | 'value'>[],
): string | null {
  if (parts.length < 2) return 'A rule that divides needs at least two parts';
  if (parts.length > MOST_PARTS) {
    return `A rule can divide into ${MOST_PARTS} parts at most`;
  }
  if (parts.filter((p) => p.kind === 'REST').length !== 1) {
    return 'Exactly one part has to take the rest';
  }
  const valued = parts.filter((p) => p.kind !== 'REST');
  if (valued.some((p) => !p.value || p.value <= 0)) {
    return 'Every amount and percentage has to be more than zero';
  }
  const percent = valued
    .filter((p) => p.kind === 'PERCENT')
    .reduce((sum, p) => sum + p.value!, 0);
  return percent >= 100
    ? 'The percentages have to leave something for the rest'
    : null;
}

/** The payment in parts; null when they leave nothing for the rest. */
export function divide(
  parts: RulePartFacts[],
  amount: number,
): SplitFacts[] | null {
  const sign = amount < 0 ? -1 : 1;
  const whole = Math.abs(cents(amount));
  const taken = parts.map((p) =>
    p.kind === 'AMOUNT'
      ? cents(p.value!)
      : p.kind === 'PERCENT'
        ? percentOf(whole, p.value!)
        : 0,
  );
  const rest = whole - taken.reduce((sum, c) => sum + c, 0);
  const each = parts.map((p, i) => (p.kind === 'REST' ? rest : taken[i]));
  // A part of nothing would only be noise
  if (each.some((c) => c <= 0)) return null;
  return parts.map(({ categoryId, costObjectId, description }, i) => ({
    amount: (sign * each[i]) / 100,
    categoryId,
    costObjectId,
    description,
  }));
}

/** How many of the last payments say what is usual. */
const RECENT = 12;
/** Up to so many times the usual amount, and down to that part of it. With
 * only percentages the size matters little: every part grows alike. */
const FAR = 1.5;
const FAR_IN_PERCENT = 3;

const median = (list: number[]) => {
  const sorted = [...list].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
};

export interface Usual {
  /** What such a payment usually is, signed; null when there were none. */
  amount: number | null;
  has: (amount: number) => boolean;
}

/**
 * Whether a payment is of a size this rule is known for: near what those it
 * fits usually are, or among those already divided, so that a size the user
 * once accepted is not asked about again. Both lists newest first.
 */
export function usualFor(
  parts: Pick<RulePartFacts, 'kind'>[],
  fitted: number[],
  divided: number[],
): Usual {
  const recent = fitted.slice(0, RECENT);
  if (!recent.length) return { amount: null, has: () => true };
  // Money back is not a payment: the direction of most of them counts
  const out = recent.filter((a) => a < 0).length * 2 >= recent.length;
  const same = (a: number) => a < 0 === out;
  const typical = median(recent.filter(same).map(Math.abs));
  const far = parts.some((p) => p.kind === 'AMOUNT') ? FAR : FAR_IN_PERCENT;
  const known = divided.filter(same).map(Math.abs);
  const low = Math.min(typical / far, ...known);
  const high = Math.max(typical * far, ...known);
  return {
    amount: (out ? -1 : 1) * (Math.round(typical * 100) / 100),
    has: (amount) =>
      same(amount) && Math.abs(amount) >= low && Math.abs(amount) <= high,
  };
}

/**
 * The splits of a payment whose amount changed: as its rule says when they
 * came from one, else the largest takes the difference. Null when that leaves
 * it nothing, and the payment is whole again.
 */
export function refit<T extends SplitFacts>(
  splits: T[],
  amount: number,
  parts: RulePartFacts[] | null,
): (T | SplitFacts)[] | null {
  if (parts) {
    const divided = divide(parts, amount);
    if (divided) return divided;
  }
  const total = splits.reduce((sum, s) => sum + cents(s.amount), 0);
  const difference = cents(amount) - total;
  if (difference === 0) return splits;
  const largest = splits.reduce((a, b) =>
    Math.abs(b.amount) > Math.abs(a.amount) ? b : a,
  );
  const now = cents(largest.amount) + difference;
  if (now === 0 || now < 0 !== largest.amount < 0) return null;
  return splits.map((s) => (s === largest ? { ...s, amount: now / 100 } : s));
}
