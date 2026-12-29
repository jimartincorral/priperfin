/**
 * What of the cash in a wallet is not explained yet. Pure functions, in whole
 * cents.
 *
 * Cash counts as spent from the moment it comes in, until the user says what it
 * went on or that it is still there. So all that comes in is a lot, and what is
 * left of a lot is spending nobody explained. What is paid out of the wallet
 * uses up lots, and a count says how much of them is still there.
 */
import { addDays, type Day } from '../monthly-balances/ledger';

/** A bank may book a withdrawal days after the money was in the wallet. */
export const LAG_DAYS = 5;

export interface Movement {
  id: string;
  day: Day;
  /** Above zero: came in. Below: paid out. */
  cents: number;
  /** When it was entered: orders it against a count of the same day. */
  at: number;
  /** The lot the user said this explains; else the order of the days decides. */
  lot?: string | null;
}

export interface Count {
  id: string;
  /** How much there was at the end of this day. */
  day: Day;
  cents: number;
  at: number;
}

export interface Lot {
  /** The movement that brought it or, when `counted`, the count. */
  id: string;
  /** Not money that came in, but what an earlier count said was there and the
   * next one no longer found. */
  counted: boolean;
  day: Day;
  cents: number;
  /** What of it nobody explained. */
  left: number;
}

export interface WalletState {
  lots: Lot[];
  /** Money in the wallet, or paid from it, that never came in: by the count or
   * payment that shows it. */
  extras: { id: string; day: Day; cents: number }[];
  /** What the last count found, less what was paid from it since. */
  held: number;
}

/** Takes up to `wanted` out of `lots`, in their order; returns what is lacking. */
function draw(lots: Lot[], wanted: number): number {
  for (const lot of lots) {
    if (!wanted) break;
    const taken = Math.min(lot.left, wanted);
    lot.left -= taken;
    wanted -= taken;
  }
  return wanted;
}

export function runWallet(movements: Movement[], counts: Count[]): WalletState {
  const inOrder = <T extends { day: Day; at: number }>(list: T[]) =>
    [...list].sort((a, b) => a.day.localeCompare(b.day) || a.at - b.at);

  const lots: Lot[] = inOrder(movements.filter((m) => m.cents > 0)).map(
    ({ id, day, cents }) => ({ id, counted: false, day, cents, left: cents }),
  );
  const byId = new Map(lots.map((lot) => [lot.id, lot]));
  const extras: WalletState['extras'] = [];
  const spentBeforeCount = new Set<Lot>();
  let held = 0;

  // What says which lot it explains does so whatever the order of the days.
  const counting = new Set(counts.map((c) => c.id));
  const claims = new Map<string, { m: Movement; cents: number }[]>();
  const paid: { m: Movement; cents: number }[] = [];
  for (const m of inOrder(movements.filter((o) => o.cents < 0))) {
    const lot = m.lot ? byId.get(m.lot) : undefined;
    if (m.lot && counting.has(m.lot)) {
      claims.set(m.lot, [...(claims.get(m.lot) ?? []), { m, cents: -m.cents }]);
      continue;
    }
    const rest = lot ? draw([lot], -m.cents) : -m.cents;
    if (rest) paid.push({ m, cents: rest });
  }

  /** The newest first: what is paid today is rarely from a withdrawal of
   * months ago, and this way it stays in its own month. */
  const open = (until: Day) =>
    lots.filter((l) => l.day <= until && !spentBeforeCount.has(l)).reverse();
  /** Booked by the bank only days later, so it was there already. */
  const onItsWay = (day: Day) =>
    lots.filter(
      (l) => !l.counted && l.day > day && l.day <= addDays(day, LAG_DAYS),
    );
  const gone = (until: Day) =>
    lots.filter((l) => l.day <= until && spentBeforeCount.has(l)).reverse();

  const extra = (id: string, day: Day, cents: number) => {
    if (cents) extras.push({ id, day, cents });
  };

  const pay = ({ m, cents }: { m: Movement; cents: number }) => {
    // The money last counted goes first: that never makes the spending look
    // lower than it is, and the next count puts it right.
    const fromHeld = Math.min(held, cents);
    held -= fromHeld;
    let rest = draw(open(m.day), cents - fromHeld);
    rest = draw(onItsWay(m.day), rest);
    rest = draw(gone(m.day), rest);
    extra(m.id, m.day, rest);
  };

  const count = (c: Count) => {
    const there = open(c.day);
    // What is still there came in last.
    let rest = draw(there, c.cents);
    const kept = Math.min(held, rest);
    const missing = held - kept;
    rest = draw(onItsWay(c.day), rest - kept);
    rest = draw(gone(c.day), rest);
    extra(c.id, c.day, rest);
    there.forEach((l) => spentBeforeCount.add(l));
    held = c.cents;

    if (missing) {
      const lot: Lot = {
        id: c.id,
        counted: true,
        day: c.day,
        cents: missing,
        left: missing,
      };
      spentBeforeCount.add(lot);
      lots.push(lot);
      lots.sort((a, b) => a.day.localeCompare(b.day));
      for (const claim of claims.get(c.id) ?? []) {
        claim.cents = draw([lot], claim.cents);
      }
    }
  };

  // In the order of the days; on the day of a count, what was entered after it
  // is taken as paid after it.
  let next = 0;
  for (const c of inOrder(counts)) {
    while (
      next < paid.length &&
      (paid[next].m.day < c.day ||
        (paid[next].m.day === c.day && paid[next].m.at <= c.at))
    ) {
      pay(paid[next++]);
    }
    count(c);
  }
  while (next < paid.length) pay(paid[next++]);
  // More than the count was missing: it was paid like anything else.
  for (const claim of [...claims.values()].flat()) {
    if (claim.cents) pay(claim);
  }

  return { lots, extras, held };
}
