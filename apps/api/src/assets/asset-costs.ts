/**
 * What a home or a car costs. Pure; AssetCostsService loads what it needs.
 *
 * A cost is what is spent on it (of a loan only the interest, as everywhere)
 * and the value it loses. What it gains is told apart: it is only there for
 * whoever sells. All amounts are in cents and above zero when money went out.
 */
import { addMonths, daysBetween } from '../loans/loan-engine';
import { addDays, toCents, type Day } from '../monthly-balances/ledger';
import { assetWorth, firstDayOf, type AssetFacts } from './asset-engine';

/** Months the figures are about, so that yearly bills are in them. */
export const COST_MONTHS = 12;
/** With less than about a month there is nothing to say yet. */
const LEAST_DAYS = 28;
const DAYS_PER_MONTH = 365.25 / 12;

export interface CostLine {
  categoryId: string | null;
  /** What of it is a cost. */
  cost: number;
  /** What left the account for it, month after month. */
  paid: number;
}

export interface CostRow {
  id: string;
  day: Day;
  description: string;
  /** What the user said about this one alone. */
  assetId: string | null;
  leftOut: boolean;
  loanId: string | null;
  /** The bill it is a payment of. */
  recurringId: string | null;
  lines: CostLine[];
}

/** What belongs to which home or car. */
export interface Links {
  loans: ReadonlyMap<string, string>;
  bills: ReadonlyMap<string, string>;
  categories: ReadonlyMap<string, string>;
}

export type PartKind = 'loan' | 'bill' | 'category' | 'none';

export interface Cost extends CostLine {
  id: string;
  day: Day;
  description: string;
  kind: PartKind;
  /** The id of the loan, the bill or the category. */
  of: string | null;
  /** The user said so for this one alone. */
  byHand: boolean;
}

/**
 * The costs of each home or car. What was said about a payment comes first,
 * then its loan, then its bill, and only then its category: two policies with
 * one insurer are in the same category, but not for the same thing.
 */
export function costsPerAsset(
  rows: CostRow[],
  links: Links,
): Map<string, Cost[]> {
  const result = new Map<string, Cost[]>();
  for (const row of rows) {
    if (row.leftOut) continue;
    const { id, day, description, loanId, recurringId } = row;
    const bill = recurringId ? links.bills.get(recurringId) : undefined;
    const whole =
      row.assetId ?? (loanId ? links.loans.get(loanId) : undefined) ?? bill;
    for (const line of row.lines) {
      const { categoryId } = line;
      const owner =
        whole ?? (categoryId ? links.categories.get(categoryId) : undefined);
      if (!owner) continue;
      const kind: PartKind = loanId
        ? 'loan'
        : bill === owner
          ? 'bill'
          : categoryId
            ? 'category'
            : 'none';
      const of = { loan: loanId, bill: recurringId, category: categoryId };
      const costs = result.get(owner) ?? [];
      costs.push({
        ...line,
        id,
        day,
        description,
        kind,
        of: kind === 'none' ? null : of[kind],
        byHand: !!row.assetId,
      });
      result.set(owner, costs);
    }
  }
  return result;
}

// ---- What it is worth ----

/** The day it was sold; null: it is still theirs. */
export function soldOn(facts: AssetFacts, today: Day): Day | null {
  const last = facts.values.filter((v) => v.day <= today).at(-1);
  return last?.value === 0 ? last.day : null;
}

/**
 * What it was worth, for what it loses. Between two typed-in figures it goes
 * from one to the other day by day: the day one is typed in is not the day
 * all of it was lost. What it was sold for is not known, so a sale is no loss.
 */
export function pacedWorth(facts: AssetFacts, day: Day): number {
  const values = facts.values.filter((v) => v.value > 0);
  const next = values.findIndex((v) => v.day > day);
  if (next === 0) return toCents(values[0].value);
  if (next < 0) return assetWorth({ ...facts, values }, day);
  const [from, to] = [values[next - 1], values[next]];
  const part = daysBetween(from.day, day) / daysBetween(from.day, to.day);
  return Math.round(
    toCents(from.value) + part * toCents(to.value - from.value),
  );
}

// ---- When ----

export interface Span {
  from: Day;
  /** The first day after it. */
  until: Day;
  months: number;
}

const later = (a: Day, b: Day) => (a > b ? a : b);
const earlier = (a: Day, b: Day) => (a < b ? a : b);

function spanOf(from: Day, until: Day): Span {
  let whole = 0;
  while (addMonths(from, whole + 1) <= until) whole++;
  const rest = daysBetween(addMonths(from, whole), until);
  return { from, until, months: whole + rest / DAYS_PER_MONTH };
}

/** Since when its costs are known: it is theirs, and payments are recorded. */
function knownFrom(facts: AssetFacts, recordedFrom: Day | null): Day | null {
  const first = firstDayOf(facts);
  return first && recordedFrom && later(first, recordedFrom);
}

/**
 * The last twelve complete months; fewer when it is not known for that long,
 * and those before the sale once it was sold. Null: it is too soon.
 */
export function lastYear(
  facts: AssetFacts,
  recordedFrom: Day | null,
  today: Day,
): Span | null {
  const since = knownFrom(facts, recordedFrom);
  if (!since) return null;
  const month = `${today.slice(0, 7)}-01`;
  const until = earlier(soldOn(facts, today) ?? month, month);
  const from = later(since, addMonths(until, -COST_MONTHS));
  return from < until && daysBetween(from, until) >= LEAST_DAYS
    ? spanOf(from, until)
    : null;
}

/** Each calendar year it was theirs, the newest first. */
export function costYears(
  facts: AssetFacts,
  recordedFrom: Day | null,
  today: Day,
): Span[] {
  const since = knownFrom(facts, recordedFrom);
  if (!since) return [];
  const end = soldOn(facts, today) ?? addDays(today, 1);
  const spans: Span[] = [];
  for (let from = since; from < end; ) {
    const next = `${Number(from.slice(0, 4)) + 1}-01-01`;
    spans.unshift(spanOf(from, earlier(next, end)));
    from = next;
  }
  return spans;
}

// ---- The figures ----

export interface Figures {
  /** Spent on it. */
  spent: number;
  lost: number;
  gained: number;
  /** Spent and lost. */
  total: number;
  /** What left the accounts, loan payments whole. */
  paid: number;
}

const within = (costs: Cost[], { from, until }: Span) =>
  costs.filter((c) => c.day >= from && c.day < until);
const sum = (costs: Cost[], of: 'cost' | 'paid') =>
  costs.reduce((total, c) => total + c[of], 0);

export function figuresOf(
  costs: Cost[],
  facts: AssetFacts,
  span: Span,
  today: Day,
): Figures {
  const inside = within(costs, span);
  const spent = sum(inside, 'cost');
  const change =
    pacedWorth(facts, span.from) -
    pacedWorth(facts, earlier(span.until, later(today, span.from)));
  const lost = Math.max(0, change);
  return {
    spent,
    lost,
    gained: Math.max(0, -change),
    total: spent + lost,
    paid: sum(inside, 'paid'),
  };
}

export interface Part {
  kind: PartKind;
  of: string | null;
  cost: number;
  /** The newest first. */
  payments: Cost[];
}

/** What the costs consist of, the dearest first. */
export function partsOf(costs: Cost[], span: Span): Part[] {
  const parts = new Map<string, Part>();
  for (const cost of within(costs, span)) {
    const { kind, of } = cost;
    const key = `${kind}|${of}`;
    const part = parts.get(key) ?? { kind, of, cost: 0, payments: [] };
    part.cost += cost.cost;
    part.payments.push(cost);
    parts.set(key, part);
  }
  for (const { payments } of parts.values()) {
    payments.sort((a, b) => b.day.localeCompare(a.day));
  }
  return [...parts.values()].sort((a, b) => b.cost - a.cost);
}

// ---- Part of the price ----

/** Around the day it was bought, this much of its price raises the question. */
const PRICE_PART = 0.1;
const PRICE_DAYS = 60;

/**
 * Large payments from when it was bought. One that was part of the price is no
 * cost: the money became the home or the car, whose lost value counts.
 */
export function maybePrice(costs: Cost[], facts: AssetFacts): Cost[] {
  const first = facts.values[0];
  if (!first?.value) return [];
  const until = addDays(first.day, PRICE_DAYS);
  return costs.filter(
    (c) =>
      !c.byHand &&
      c.kind !== 'loan' &&
      c.day >= first.day &&
      c.day <= until &&
      c.cost >= toCents(first.value) * PRICE_PART,
  );
}

// ---- Kilometres ----

export interface Reading {
  day: Day;
  km: number;
}

/** Driven per year, by the readings of about the last one. Null: too few. */
export function kmPerYear(readings: Reading[]): number | null {
  const sorted = [...readings].sort((a, b) => a.day.localeCompare(b.day));
  const last = sorted.at(-1);
  if (!last) return null;
  const yearAgo = addMonths(last.day, -12);
  const first = sorted.filter((r) => r.day <= yearAgo).at(-1) ?? sorted[0];
  const days = daysBetween(first.day, last.day);
  const km = last.km - first.km;
  return days >= LEAST_DAYS && km > 0 ? (km / days) * 365.25 : null;
}

/** What each of them costs, in cents and parts of them. */
export const perKm = (cost: number, { months }: Span, yearly: number) =>
  ((cost / months) * 12) / yearly;
