import { runWallet } from './cash-engine';
import { dateOf, keepRows, type KeptRow, type Source } from './cash-rows';

const source = (over: Partial<Source> = {}): Source => ({
  id: 'bank-a',
  categoryId: 'cash',
  costObjectId: null,
  assetId: null,
  assetLeftOut: false,
  exceptional: false,
  ...over,
});
const cameIn = (from: Source | undefined = source()) =>
  new Map([
    ['a', { date: dateOf('2026-12-10'), description: 'Cajero', source: from }],
  ]);
const wallet = (...paid: number[]) =>
  runWallet(
    [
      { id: 'a', day: '2026-12-10', cents: 10000, at: 1 },
      ...paid.map((cents, i) => ({
        id: `p${i}`,
        day: '2026-12-12',
        cents: -cents,
        at: 2 + i,
      })),
    ],
    [],
  );
const row = (over: Partial<KeptRow> = {}): KeptRow => ({
  id: 'r',
  cashKey: 'left:a',
  amount: -100,
  date: dateOf('2026-12-10'),
  description: 'Cajero',
  categoryId: 'cash',
  ...over,
});

describe('keepRows', () => {
  it('books what is not explained as the withdrawal was', () => {
    const from = source({
      costObjectId: 'trip',
      assetId: 'car',
      exceptional: true,
    });
    expect(keepRows(wallet(3000), [], cameIn(from), null).add).toEqual([
      {
        cashKey: 'left:a',
        amount: -70,
        date: dateOf('2026-12-10'),
        description: 'Cajero',
        categoryId: 'cash',
        costObjectId: 'trip',
        assetId: 'car',
        assetLeftOut: false,
        exceptional: true,
        isTransfer: false,
      },
    ]);
  });

  it('uses the category of the wallet for a withdrawal without one', () => {
    const from = source({ categoryId: null });
    const { add } = keepRows(wallet(), [], cameIn(from), 'other');
    expect(add[0].categoryId).toBe('other');
    // Which is not something the user said about this withdrawal.
    expect(
      keepRows(wallet(), [row({ categoryId: 'other' })], cameIn(from), 'other')
        .sources,
    ).toEqual([]);
  });

  it('leaves what is right alone', () => {
    expect(keepRows(wallet(), [row()], cameIn(), null)).toEqual({
      add: [],
      change: [],
      remove: [],
      sources: [],
    });
  });

  it('follows what is left, and keeps the category it was given', () => {
    const changes = keepRows(
      wallet(2500),
      [row({ categoryId: 'mine' })],
      cameIn(),
      null,
    );
    expect(changes.change).toEqual([
      {
        id: 'r',
        data: {
          amount: -75,
          date: dateOf('2026-12-10'),
          description: 'Cajero',
        },
      },
    ]);
    expect(changes.sources).toEqual([{ id: 'bank-a', categoryId: 'mine' }]);
  });

  it('removes what is explained, and a row that is there twice', () => {
    expect(keepRows(wallet(10000), [row()], cameIn(), null).remove).toEqual([
      'r',
    ]);
    expect(
      keepRows(wallet(), [row(), row({ id: 's' })], cameIn(), null).remove,
    ).toEqual(['s']);
  });

  it('adds cash that never came in without making it income', () => {
    const state = runWallet(
      [],
      [{ id: 'c', day: '2026-12-20', cents: 4000, at: 1 }],
    );
    expect(keepRows(state, [], new Map(), 'cash').add).toMatchObject([
      { cashKey: 'extra:c', amount: 40, isTransfer: true, categoryId: null },
    ]);
  });

  it('books what a count found missing on the day of the count', () => {
    const state = runWallet(
      [],
      [
        { id: 'c', day: '2026-12-20', cents: 4000, at: 1 },
        { id: 'd', day: '2026-12-28', cents: 1000, at: 2 },
      ],
    );
    expect(
      keepRows(state, [], new Map(), 'cash').add.find(
        (r) => r.cashKey === 'left:d',
      ),
    ).toMatchObject({
      amount: -30,
      date: dateOf('2026-12-28'),
      categoryId: 'cash',
      isTransfer: false,
    });
  });
});
