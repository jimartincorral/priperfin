import { likelyCosts, type LikelyFacts } from './likely-costs';

const car = { id: 'car', name: 'Seat Ibiza', kind: 'CAR' as const };
const home = { id: 'home', name: 'Piso Centro', kind: 'HOME' as const };
const category = (id: string, name = id, over: object = {}) => ({
  id,
  name,
  parentId: null,
  assetId: null,
  ...over,
});
const paid = (categoryId: string, ...codes: Array<string | null>) =>
  codes.map((mcc) => ({ categoryId, mcc }));
const likely = (over: Partial<LikelyFacts>) => {
  const { categories, bills, fuel } = likelyCosts({
    assets: [car, home],
    categories: [],
    bills: [],
    payments: [],
    loans: [],
    ...over,
  });
  return {
    categories: Object.fromEntries(categories),
    bills: Object.fromEntries(bills),
    fuel: [...fuel],
  };
};

describe('likelyCosts', () => {
  it('goes by the kind of shop', () => {
    expect(
      likely({
        categories: ['a', 'b', 'c', 'd'].map((id) => category(id)),
        payments: [
          ...paid('a', '5541', '5541', '5542', '5411', null),
          ...paid('b', '4900', '4900', '4900'),
          // Too few, and too little of it
          ...paid('c', '7523', '7523'),
          ...paid('d', '7523', '7523', '7523', '5411', '5411', '5411'),
        ],
      }),
    ).toEqual({ categories: { a: 'car', b: 'home' }, bills: {}, fuel: ['a'] });
  });

  it('cannot tell two cars apart by the shop, but by their name', () => {
    const other = { id: 'van', name: 'Seat Leon', kind: 'CAR' as const };
    expect(
      likely({
        assets: [car, other],
        categories: [category('fuel'), category('ibiza', 'Taller Ibiza')],
        bills: [
          { id: 'b1', name: 'Seguro León', assetId: null },
          // Both are one
          { id: 'b2', name: 'Seguro Seat', assetId: null },
          { id: 'b3', name: 'Seguro Ibiza', assetId: 'van' },
        ],
        payments: paid('fuel', '5541', '5541', '5541'),
      }),
    ).toEqual({
      categories: { ibiza: 'car' },
      bills: { b1: 'van' },
      fuel: ['fuel'],
    });
  });

  it('takes what is in the same group, and leaves what was said', () => {
    expect(
      likely({
        categories: [
          category('group', 'Coche', { assetId: 'car' }),
          category('tyres', 'Ruedas', { parentId: 'group' }),
          category('said', 'Garaje', { parentId: 'group', assetId: 'home' }),
        ],
      }).categories,
    ).toEqual({ tyres: 'car' });
  });

  describe('next to the payments of a loan', () => {
    const categories = [
      category('group', 'Facturas'),
      category('loan', 'Cuota', { parentId: 'group' }),
      category('power', 'Luz', { parentId: 'group' }),
      category('unused', 'Agua', { parentId: 'group' }),
      category('food', 'Comida'),
    ];
    const payments = paid('power', null).concat(paid('food', null));

    it('are the other costs of what it paid for', () => {
      const loans = [{ categoryId: 'loan', assetId: 'home' }];
      expect(likely({ categories, payments, loans }).categories).toEqual({
        power: 'home',
      });
    });

    it('it cannot tell when they paid for different things', () => {
      for (const assetId of ['car', null]) {
        const loans = [
          { categoryId: 'loan', assetId: 'home' },
          { categoryId: 'group', assetId },
          { categoryId: 'loan', assetId: 'home' },
        ];
        expect(likely({ categories, payments, loans }).categories).toEqual({});
      }
    });
  });
});
