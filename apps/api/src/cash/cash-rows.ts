/**
 * The rows PriPerFin keeps in a wallet by itself: what is not explained yet,
 * as the spending it counts as, and cash that never came in. Pure: says what to
 * add, change and remove so that they agree with the wallet.
 */
import { fromCents } from '../monthly-balances/ledger';
import type { WalletState } from './cash-engine';

export const leftKey = (id: string) => `left:${id}`;
export const extraKey = (id: string) => `extra:${id}`;

/** For search and exports; the screens have their own words for these. */
const COUNTED = 'Cash gone since the last count';
const EXTRA = 'Cash that was already there';

export const dateOf = (day: string) => new Date(`${day}T00:00:00.000Z`);

/** What the bank row a lot came from says about it. */
export interface Source {
  /** The bank's side of it. */
  id: string;
  categoryId: string | null;
  costObjectId: string | null;
  assetId: string | null;
  assetLeftOut: boolean;
  exceptional: boolean;
}

export interface KeptRow {
  id: string;
  cashKey: string;
  /** Signed. */
  amount: number;
  date: Date;
  description: string;
  categoryId: string | null;
}

type Values = Pick<KeptRow, 'amount' | 'date' | 'description'>;
type NewRow = Omit<KeptRow, 'id'> &
  Omit<Source, 'id' | 'categoryId'> & { isTransfer: boolean };

export interface RowChanges {
  add: NewRow[];
  change: { id: string; data: Values }[];
  remove: string[];
  /** Categories the user gave what is not explained, to keep on the bank's
   * side: that is where it comes from when all of it was explained once. */
  sources: { id: string; categoryId: string | null }[];
}

export function keepRows(
  state: WalletState,
  existing: KeptRow[],
  /** What came in, by its id in the wallet. */
  cameIn: Map<string, { date: Date; description: string; source?: Source }>,
  walletCategoryId: string | null,
): RowChanges {
  const wanted = new Map<string, NewRow>();
  for (const lot of state.lots) {
    if (!lot.left) continue;
    const from = cameIn.get(lot.id);
    wanted.set(leftKey(lot.id), {
      cashKey: leftKey(lot.id),
      amount: -fromCents(lot.left),
      date: from?.date ?? dateOf(lot.day),
      description: from?.description ?? COUNTED,
      categoryId: from?.source?.categoryId ?? walletCategoryId,
      costObjectId: from?.source?.costObjectId ?? null,
      assetId: from?.source?.assetId ?? null,
      assetLeftOut: from?.source?.assetLeftOut ?? false,
      exceptional: from?.source?.exceptional ?? false,
      isTransfer: false,
    });
  }
  for (const { id, day, cents } of state.extras) {
    wanted.set(extraKey(id), {
      cashKey: extraKey(id),
      amount: fromCents(cents),
      date: dateOf(day),
      description: EXTRA,
      categoryId: null,
      costObjectId: null,
      assetId: null,
      assetLeftOut: false,
      exceptional: false,
      isTransfer: true,
    });
  }

  const changes: RowChanges = { add: [], change: [], remove: [], sources: [] };
  const sources = new Map(
    [...cameIn].flatMap(([id, { source }]) =>
      source ? [[leftKey(id), source] as const] : [],
    ),
  );
  const kept = new Set<string>();
  for (const row of existing) {
    const source = sources.get(row.cashKey);
    const given = source?.categoryId ?? walletCategoryId;
    if (source && row.categoryId !== given) {
      changes.sources.push({ id: source.id, categoryId: row.categoryId });
    }
    const want = wanted.get(row.cashKey);
    if (!want || kept.has(row.cashKey)) {
      changes.remove.push(row.id);
      continue;
    }
    kept.add(row.cashKey);
    if (
      row.amount !== want.amount ||
      row.date.getTime() !== want.date.getTime() ||
      row.description !== want.description
    ) {
      const { amount, date, description } = want;
      changes.change.push({ id: row.id, data: { amount, date, description } });
    }
  }
  changes.add = [...wanted.values()].filter((w) => !kept.has(w.cashKey));
  return changes;
}
