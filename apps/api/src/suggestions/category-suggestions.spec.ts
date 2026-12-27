import { CategoryFacts, suggestCategories } from './category-suggestions';
import { entry, household, monthly } from './suggestion-fixtures';

const now = new Date('2026-12-27T00:00:00.000Z');
const category = (
  id: string,
  over: Partial<CategoryFacts> = {},
): CategoryFacts => ({
  id,
  name: id,
  type: 'EXPENSE',
  parentId: null,
  uses: 50,
  usesLastYear: 30,
  firstUse: new Date('2024-01-01T00:00:00.000Z'),
  settled: false,
  ...over,
});

describe('suggestCategories', () => {
  it('splits off a shop that is a large part of a category', () => {
    const entries = [
      ...household(),
      ...monthly('2026-01', 12, (m) => [
        entry(`${m}-08`, -40, 'COMPRA TARJ. 5402 LEROY MERLIN', 'home'),
        entry(`${m}-18`, -25, 'COMPRA TARJ. 5402 FERRETERIA PEPE', 'home'),
      ]),
    ];
    const found = suggestCategories(entries, [], [category('home')], now);
    expect(found).toMatchObject([
      {
        kind: 'category-split',
        basis: { kind: 'words', text: 'leroy' },
        name: 'Leroy Merlin',
        fromId: 'home',
        intoId: 'home',
        amount: 480,
      },
    ]);
    expect(found[0].transactionIds).toHaveLength(12);
    expect(found[0].share).toBeCloseTo(40 / 93);
  });

  it('puts what is split off a subcategory next to it', () => {
    const names = ['Lopez', 'Central', 'Sol'];
    const entries = monthly('2026-01', 12, (m, i) => [
      entry(`${m}-08`, -40, `Farmacia ${names[i % 3]}`, 'care'),
      entry(`${m}-18`, -45, 'Peluqueria Pepa', 'care'),
    ]);
    const [split] = suggestCategories(
      entries,
      [],
      [category('health'), category('care', { parentId: 'health' })],
      now,
    );
    expect(split).toMatchObject({
      name: 'Farmacia',
      fromId: 'care',
      intoId: 'health',
    });
  });

  it('does not split one shop off a subcategory, whatever the towns', () => {
    const towns = ['Madrid', 'Valencia', 'Sevilla'];
    const entries = monthly('2026-01', 12, (m, i) => [
      entry(`${m}-08`, -40, `Mercadona ${towns[i % 3]}`, 'shop'),
      entry(`${m}-18`, -45, `Consum ${towns[(i + 1) % 3]}`, 'shop'),
    ]);
    const shop = category('shop', { parentId: 'food' });
    expect(suggestCategories(entries, [], [shop], now)).toEqual([]);
    // As a category of its own, undivided, it can be
    expect(
      suggestCategories(entries, [], [category('shop')], now),
    ).toMatchObject([{ kind: 'category-split' }]);
  });

  it('names a kind of shop by its code when several shops share it', () => {
    const shops = ['Bar Pepe', 'Meson Luis', 'Trattoria Roma'];
    const entries = monthly('2026-01', 12, (m, i) => [
      entry(`${m}-08`, -30, shops[i % 3], 'food', { mcc: '5812' }),
      entry(`${m}-18`, -60, 'Mercadona', 'food', { mcc: '5411' }),
      entry(`${m}-20`, -10, 'Fruteria', 'food', { mcc: '5499' }),
    ]);
    expect(
      suggestCategories(entries, [], [category('food')], now),
    ).toMatchObject([{ kind: 'category-split' }]);
    const [split] = suggestCategories(
      entries,
      [],
      [category('food'), category('mercadona', { parentId: 'food' })],
      now,
    );
    expect(split).toMatchObject({
      basis: { kind: 'mcc', text: '5812' },
      name: null,
    });
  });

  it('offers a category for spending that fits nowhere yet', () => {
    const vet = monthly('2026-05', 7, (m) =>
      entry(`${m}-08`, -30, 'Clinica Veterinaria Lua'),
    );
    const found = suggestCategories(
      [...household(), ...vet],
      vet,
      [category('food')],
      now,
    );
    expect(found).toMatchObject([
      {
        kind: 'category-new',
        name: 'Clinica Veterinaria',
        amount: 210,
        transactionIds: vet.map((e) => e.id),
      },
    ]);
    // Not for a category that exists already, nor for five payments
    const exists = category('x', { name: 'Clínica veterinaria' });
    expect(suggestCategories(vet, vet, [exists], now)).toEqual([]);
    const few = vet.slice(0, 5);
    expect(suggestCategories(few, few, [], now)).toEqual([]);
  });

  it('merges an old subcategory that is hardly used into its group', () => {
    const rare = { parentId: 'fun', uses: 4, usesLastYear: 1 };
    const kinds = (over: Partial<CategoryFacts>) =>
      suggestCategories([], [], [category('zoo', { ...rare, ...over })], now);
    expect(kinds({})).toMatchObject([
      { kind: 'category-merge', fromId: 'zoo', intoId: 'fun' },
    ]);
    expect(kinds({ usesLastYear: 3 })).toEqual([]);
    expect(kinds({ settled: true })).toEqual([]);
    expect(kinds({ parentId: null })).toEqual([]);
    // Just created, or never used yet
    expect(kinds({ firstUse: new Date('2026-11-01') })).toEqual([]);
    expect(kinds({ uses: 0, usesLastYear: 0, firstUse: null })).toEqual([]);
  });
});
