/**
 * Which categories and bills probably belong to which home or car. Pure. It
 * knows no words: it goes by the kind of shop the card network reports, by the
 * names the user gave things, by the group a category is in, and by the group
 * the payments of its loan are in.
 */
import type { AssetKind } from '../generated/client';

/** What a car runs on: petrol stations, pumps and charging points. */
const FUEL = ['5541', '5542', '5552'];

const SHOPS: Record<AssetKind, Set<string>> = {
  CAR: new Set([
    ...FUEL,
    '4784', // tolls
    '5511', // dealers
    '5521',
    '5532', // tyres
    '5533', // parts
    '7523', // parking
    '7531', // repairs
    '7534',
    '7535',
    '7538',
    '7542', // car washes
    '7549', // towing
  ]),
  HOME: new Set([
    '0780', // gardening
    '1520', // builders
    '1711', // heating and plumbing
    '1731', // electricians
    '1740',
    '1750',
    '1761',
    '1771',
    '1799',
    '4900', // electricity, gas and water
    '5200', // DIY
    '5211',
    '5231',
    '5251',
    '5261', // garden centres
    '5983', // heating oil
    '7342',
    '7349', // cleaning
    '7623', // air conditioning
  ]),
  OTHER: new Set(),
};

/** How many payments have to say it, and what part of those with a code. */
const LEAST = 3;
const MOST = 0.6;

export interface LikelyFacts {
  /** Those still theirs. */
  assets: Array<{ id: string; name: string; kind: AssetKind }>;
  categories: Array<{
    id: string;
    name: string;
    parentId: string | null;
    assetId: string | null;
  }>;
  bills: Array<{ id: string; name: string; assetId: string | null }>;
  /** One per payment, or per part of a divided one. */
  payments: Array<{ categoryId: string | null; mcc: string | null }>;
  /** Where the payments of loans are booked, and what the loan paid for. */
  loans: Array<{ categoryId: string; assetId: string | null }>;
}

export interface Likely {
  /** Category or bill, and whose cost it would be. */
  categories: Map<string, string>;
  bills: Map<string, string>;
  /** Categories that are mostly fuel. */
  fuel: Set<string>;
}

const wordsOf = (name: string) =>
  name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 2);

export function likelyCosts(facts: LikelyFacts): Likely {
  const { assets, categories, payments } = facts;
  const codes = new Map<string, string[]>();
  for (const { categoryId, mcc } of payments) {
    if (!categoryId || !mcc) continue;
    const list = codes.get(categoryId) ?? [];
    list.push(mcc);
    codes.set(categoryId, list);
  }
  const mostly = (id: string, shops: { has(code: string): boolean }) => {
    const list = codes.get(id) ?? [];
    const fit = list.filter((code) => shops.has(code)).length;
    return fit >= LEAST && fit >= list.length * MOST;
  };

  // A word two of them share says nothing about either
  const words = new Map<string, string | null>();
  for (const { id, name } of assets) {
    for (const word of new Set(wordsOf(name))) {
      words.set(word, words.has(word) ? null : id);
    }
  }
  /** The only one its name speaks of. */
  const named = (name: string): string | null => {
    const found = new Set(
      wordsOf(name).flatMap((word) => words.get(word) ?? []),
    );
    return found.size === 1 ? [...found][0] : null;
  };
  /** With two cars, the shop does not say which. */
  const onlyOne = (kind: AssetKind) => {
    const some = assets.filter((a) => a.kind === kind);
    return some.length === 1 ? some[0].id : null;
  };

  const byId = new Map(categories.map((c) => [c.id, c]));
  const fuel = new Set(
    categories.filter((c) => mostly(c.id, new Set(FUEL))).map((c) => c.id),
  );

  // Next to the mortgage are the other costs of the home, unless loans for
  // different things are together
  const groupOf = (id: string) => byId.get(id)?.parentId ?? id;
  const besideLoan = new Map<string, string | null>();
  for (const { categoryId, assetId } of facts.loans) {
    const group = groupOf(categoryId);
    const same = !besideLoan.has(group) || besideLoan.get(group) === assetId;
    besideLoan.set(group, same ? assetId : null);
  }
  const spent = new Set(payments.map((p) => p.categoryId));

  const result: Likely = { categories: new Map(), bills: new Map(), fuel };
  for (const category of categories) {
    if (category.assetId) continue;
    const parent = category.parentId ? byId.get(category.parentId) : undefined;
    const owner =
      named(category.name) ??
      (parent && (parent.assetId ?? named(parent.name))) ??
      (['CAR', 'HOME'] as const)
        .filter((kind) => mostly(category.id, SHOPS[kind]))
        .map(onlyOne)[0] ??
      (spent.has(category.id) ? besideLoan.get(groupOf(category.id)) : null);
    if (owner) result.categories.set(category.id, owner);
  }
  for (const { id, name, assetId } of facts.bills) {
    const owner = assetId ? null : named(name);
    if (owner) result.bills.set(id, owner);
  }
  return result;
}
