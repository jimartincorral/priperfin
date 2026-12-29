import type { AssetCost, AssetCosts, AssetCostsInput, AssetKind, CostPart, CostYear } from '../api/client';
import { i18n } from '../i18n/i18n';
import { tickGroups, type TickGroup } from './category-ticks';
import { monthName, whole } from './savings-pace';

/** What a home or a car costs, in words. */

const t = (key: string, params?: Record<string, string | number>) => i18n.t(`ownership.${key}`, params);
const round = (value: number) => whole(Math.round(value));

export const ASSET_GLYPHS: Record<AssetKind, string> = { HOME: 'home', CAR: 'directions_car', OTHER: 'diamond' };

/** Homes first, then cars; what is sold comes last. */
export function inOrder(assets: AssetCost[]): AssetCost[] {
  const kinds: AssetKind[] = ['HOME', 'CAR', 'OTHER'];
  const rank = (a: AssetCost) => kinds.indexOf(a.kind) + (a.soldOn ? kinds.length : 0);
  return [...assets].sort((a, b) => rank(a) - rank(b));
}

export const costsLink = (id: string, choose = false) =>
  `ownership?${new URLSearchParams({ id, ...(choose ? { choose: '1' } : {}) })}`;

/** What the monthly figure is about. */
export function basisText({ from, to, lost }: CostYear): string {
  const [first, last] = [from, to].map((day) => day.slice(0, 7));
  return first === last
    ? t(lost > 0 ? 'basis_lost_one' : 'basis_one', { month: monthName(first) })
    : t(lost > 0 ? 'basis_lost' : 'basis', {
        from: monthName(first, 'long', first.slice(0, 4) !== last.slice(0, 4)),
        to: monthName(last),
      });
}

const wholeMonths = (months: number) => Math.max(1, Math.round(months));

export function monthsLabel(months: number): string {
  const count = wholeMonths(months);
  return count === 1 ? t('total_one') : t('total', { count });
}

/** "2025", or "2026, 3 months" when it was not theirs all year. */
export function yearLabel({ from, to, months }: CostYear, today: string): string {
  const year = from.slice(0, 4);
  if (from.endsWith('-01-01') && to.endsWith('-12-31')) return year;
  if (from.endsWith('-01-01') && to === today) return t('year_so_far', { year });
  const count = wholeMonths(months);
  return count === 1 ? t('year_part_one', { year }) : t('year_part', { year, count });
}

/** Per month only of a whole year: a yearly bill makes a few months look dear. */
export function yearText({ months, perMonth, lost, gained }: CostYear): string {
  return [
    months > 11.5 && t('year_month', { amount: round(perMonth) }),
    lost > 0 && t('year_lost', { amount: round(lost) }),
    gained > 0 && t('year_gained', { amount: round(gained) }),
  ].filter(Boolean).join(' · ');
}

export interface CostRow extends Omit<CostPart, 'kind' | 'id'> {
  key: string;
  kind: CostPart['kind'] | 'lost';
  name: string;
  perMonth: number;
  /** Of the dearest one, for its bar. */
  share: number;
}

/** What the cost consists of, the value it lost included; dearest first. */
export function costRows(year: NonNullable<AssetCost['year']>): CostRow[] {
  const rows = [
    ...year.parts.map((part) => ({
      ...part,
      key: `${part.kind}|${part.id}`,
      name: part.kind === 'loan' ? t('part_loan', { name: part.name ?? '' }) : part.name ?? t('part_none'),
    })),
    ...(year.lost > 0
      ? [{ key: 'lost', kind: 'lost' as const, name: t('part_lost'), icon: null, amount: year.lost, payments: [] }]
      : []),
  ].sort((a, b) => b.amount - a.amount);
  const most = Math.max(...rows.map((r) => r.amount), 0);
  return rows.map((r) => ({
    ...r,
    perMonth: r.amount / year.months,
    share: most > 0 ? Math.max(0, r.amount / most) : 0,
  }));
}

export const kmText = (km: number) => `${km.toLocaleString(i18n.getLocale(), { maximumFractionDigits: 0 })} km`;

/** What to say about its cost where it is listed; null: nothing is known. */
export function costLine(cost: AssetCost | undefined): string | null {
  return cost?.year && cost.year.parts.length ? t('line', { amount: round(cost.year.perMonth) }) : null;
}

/** "Fuel, Insurance and 2 more" */
export function namesText(names: string[], most = 4): string {
  // One more than fits would take as much room as saying so
  const shown = names.length > most ? names.slice(0, most - 1) : names;
  const rest = names.length - shown.length;
  const all = rest ? [...shown, t('more', { count: rest })] : shown;
  return all.length < 2 ? all.join('') : t('and', { list: all.slice(0, -1).join(', '), last: all.at(-1)! });
}

// ---- Choosing what belongs to it ----

export interface Choice {
  groups: TickGroup[];
  bills: AssetCosts['bills'];
  /** What is ticked when the dialog opens. */
  categoryIds: Set<string>;
  recurringIds: Set<string>;
  fuelIds: Set<string>;
  suggested: Set<string>;
}

/**
 * What can be a cost of one. The likely ones are ticked the first time; later
 * on they are only marked, because by then they were left out before.
 */
export function choiceFor(costs: AssetCosts, asset: AssetCost): Choice {
  const { likely, chosen } = asset;
  const start = (saved: string[], probable: string[]) => new Set(chosen ? saved : [...saved, ...probable]);
  const mine = <T extends { id: string; assetId: string | null }>(list: T[]) =>
    list.filter((c) => c.assetId === asset.id).map((c) => c.id);
  const categoryIds = start(mine(costs.categories), likely.categoryIds);
  const recurringIds = start(mine(costs.bills), likely.recurringIds);
  const suggested = new Set([...likely.categoryIds, ...likely.recurringIds]);
  return {
    groups: tickGroups(costs.categories.map((c) => ({
      ...c,
      monthly: costs.categories.reduce((sum, child) => sum + (child.parentId === c.id ? child.own : 0), c.own),
      ticked: categoryIds.has(c.id) || suggested.has(c.id),
    }))),
    bills: costs.bills
      .filter((b) => !b.ended || recurringIds.has(b.id))
      .sort((a, b) => b.monthly - a.monthly),
    categoryIds,
    recurringIds,
    fuelIds: start(costs.categories.filter((c) => c.isFuel && c.assetId === asset.id).map((c) => c.id), likely.fuelIds),
    suggested,
  };
}

/** Those of the ticked categories that can be the fuel. */
export const fuelRows = (groups: TickGroup[], categoryIds: ReadonlySet<string>) =>
  groups.flatMap((g) => (g.rows.length ? g.rows : [g]).map((r) => ({ ...r, name: r.name ?? g.name })))
    .filter((r) => categoryIds.has(r.id));

export const inputFor = (categoryIds: Set<string>, recurringIds: Set<string>, fuelIds: Set<string>): AssetCostsInput => ({
  categoryIds: [...categoryIds],
  recurringIds: [...recurringIds],
  fuelIds: [...fuelIds].filter((id) => categoryIds.has(id)),
});
