/**
 * What everything was worth on each of a number of days: the accounts, what
 * belongs to none of them, the investments, a home and other valuables, and
 * what is owed on loans. Pure; NetWorthService loads what it needs.
 *
 * The everyday money follows the rule of BalancesService.parts, so today's
 * figure is the all-accounts balance of the Expenses screen plus the
 * investments and valuables, less the loans. Looking back, AccountLedger.over
 * keeps the line from jumping where a starting balance was set.
 */
import {
  AccountLedger,
  addDays,
  fromCents,
  type Day,
} from '../monthly-balances/ledger';
import {
  InvestmentFacts,
  InvestmentHistory,
} from '../investments/investment-engine';
import { AssetFacts, assetWorth, firstDayOf } from '../assets/asset-engine';
import { LoanFacts, LoanHistory, startOf } from '../loans/loan-engine';

type MonthStart = { month: string; balance: number };

export interface NetWorthFacts {
  accounts: Array<{
    id: string;
    name: string;
    type: string;
    initialBalance: number;
    monthly: MonthStart[];
    isWallet?: boolean;
  }>;
  /** The all-accounts starting balances set on the Expenses screen. */
  allStarts: MonthStart[];
  entries: Array<{ day: Day; amount: number; accountId: string | null }>;
  investments: Array<{ id: string; name: string; facts: InvestmentFacts }>;
  assets: Array<{ id: string; name: string; facts: AssetFacts }>;
  loans: Array<{ id: string; name: string; facts: LoanFacts }>;
}

export type NetWorthKind =
  | 'account'
  | 'card'
  | 'other'
  | 'investment'
  | 'asset'
  | 'loan';

export interface NetWorthPart {
  kind: NetWorthKind;
  /** Null for what belongs to no account. */
  id: string | null;
  name: string;
  /** One figure per day asked for; what is owed is negative. */
  values: number[];
}

export interface NetWorthTotals {
  total: number;
  accounts: number;
  cards: number;
  other: number;
  investments: number;
  /** A home, a car and other valuables. */
  assets: number;
  /** Negative. */
  loans: number;
}

export function netWorthParts(
  facts: NetWorthFacts,
  days: Day[],
): NetWorthPart[] {
  const entriesOf = new Map<string | null, NetWorthFacts['entries']>();
  const known = new Set(facts.accounts.map((a) => a.id));
  for (const entry of facts.entries) {
    const id =
      entry.accountId && known.has(entry.accountId) ? entry.accountId : null;
    const list = entriesOf.get(id);
    if (list) list.push(entry);
    else entriesOf.set(id, [entry]);
  }

  // In cents until the end, so the parts always add up to the total
  const accounts = facts.accounts.map((account) => {
    const ledger = new AccountLedger(
      account,
      account.monthly,
      entriesOf.get(account.id) ?? [],
    );
    return { account, cents: days.map((day) => ledger.over(day)) };
  });

  const nothing = { type: 'DEBIT', initialBalance: 0 };
  const everything = facts.allStarts.length
    ? new AccountLedger(nothing, facts.allStarts, facts.entries)
    : null;
  const unassigned = new AccountLedger(nothing, [], entriesOf.get(null) ?? []);
  const other = days.map((day, i) =>
    everything
      ? everything.over(day) - accounts.reduce((sum, a) => sum + a.cents[i], 0)
      : unassigned.at(day),
  );

  const money = (cents: number[]) => cents.map(fromCents);
  const parts: NetWorthPart[] = accounts
    // A wallet nobody counted holds nothing: all of its cash counts as spent
    .filter(({ account, cents }) => !account.isWallet || cents.some(Boolean))
    .map(({ account, cents }) => ({
      kind: account.type === 'CREDIT' ? 'card' : 'account',
      id: account.id,
      name: account.name,
      values: money(cents),
    }));
  if (other.some((cents) => cents !== 0)) {
    parts.push({ kind: 'other', id: null, name: '', values: money(other) });
  }
  for (const { id, name, facts: investment } of facts.investments) {
    const history = new InvestmentHistory(investment);
    parts.push({
      kind: 'investment',
      id,
      name,
      values: money(days.map((day) => history.worth(day))),
    });
  }
  for (const { id, name, facts: asset } of facts.assets) {
    parts.push({
      kind: 'asset',
      id,
      name,
      values: money(days.map((day) => assetWorth(asset, day))),
    });
  }
  for (const { id, name, facts: loan } of facts.loans) {
    const history = new LoanHistory(loan);
    parts.push({
      kind: 'loan',
      id,
      name,
      values: money(days.map((day) => 0 - history.owed(day))),
    });
  }
  return parts;
}

/** The parts added up for one of the days. */
export function totalsAt(parts: NetWorthPart[], index: number): NetWorthTotals {
  const of = (kind?: NetWorthKind) =>
    fromCents(
      parts
        .filter((p) => !kind || p.kind === kind)
        .reduce((sum, p) => sum + Math.round(p.values[index] * 100), 0),
    );
  return {
    total: of(),
    accounts: of('account'),
    cards: of('card'),
    other: of('other'),
    investments: of('investment'),
    assets: of('asset'),
    loans: of('loan'),
  };
}

/** The first day anything is recorded, or null. */
export function firstDay(facts: NetWorthFacts): Day | null {
  const days = [
    ...facts.entries.map((e) => e.day),
    ...facts.investments.map((i) => new InvestmentHistory(i.facts).firstDay),
    ...facts.assets.map((a) => firstDayOf(a.facts)),
    ...facts.loans.map((l) => startOf(l.facts)),
  ].filter((day): day is Day => day !== null);
  return days.length ? days.reduce((a, b) => (a < b ? a : b)) : null;
}

/** The last day of each month from `first` on, and then `today`. */
export function monthEnds(first: string, today: Day): Day[] {
  const days: Day[] = [];
  let [year, month] = first.split('-').map(Number);
  for (;;) {
    if (month === 12) {
      year += 1;
      month = 1;
    } else month += 1;
    const next = `${year}-${String(month).padStart(2, '0')}-01`;
    if (next > today) break;
    days.push(addDays(next, -1));
  }
  days.push(today);
  return days;
}
