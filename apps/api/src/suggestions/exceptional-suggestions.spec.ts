import {
  suggestExceptional,
  type ExceptionalEntry,
} from './exceptional-suggestions';

let n = 0;
const entry = (
  day: string,
  amount: number,
  over: Partial<ExceptionalEntry> = {},
): ExceptionalEntry => ({
  id: `e${++n}`,
  date: new Date(`${day}T00:00:00.000Z`),
  amount,
  payee: `shop ${n}`,
  categoryId: 'home',
  type: 'EXPENSE',
  exceptional: false,
  settled: false,
  ...over,
});
const months = (from: string, count: number) =>
  Array.from({ length: count }, (_, i) => {
    const [y, m] = from.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1 + i, 1)).toISOString().slice(0, 7);
  });
/** 1000 a month to the same few, and a salary of 2000. */
const usual = (from: string, count: number) =>
  months(from, count).flatMap((m) => [
    entry(`${m}-02`, 2000, {
      payee: 'work',
      categoryId: 'pay',
      type: 'INCOME',
    }),
    entry(`${m}-05`, -600, { payee: 'food', categoryId: 'food' }),
    entry(`${m}-12`, -400, { payee: 'rent', categoryId: 'rent' }),
  ]);
const ask = (entries: ExceptionalEntry[], dataFrom = '2025-01', no = '') =>
  suggestExceptional(entries, '2026-12', dataFrom, (id) => id === no);

describe('suggestExceptional', () => {
  const two = usual('2025-01', 24);
  const sofa = entry('2026-10-08', -900, { id: 'sofa' });

  it('asks about one that is large and seldom', () => {
    expect(ask([...two, sofa])).toEqual([
      {
        kind: 'exceptional',
        transaction: { id: 'sofa', date: '2026-10-08', amount: -900 },
        monthly: 75,
        usual: 1000,
        unsure: false,
      },
    ]);
    expect(ask([...two, sofa], '2025-01', 'sofa')).toEqual([]);
    expect(ask([...two, { ...sofa, exceptional: true }])).toEqual([]);
    expect(ask(two)).toEqual([]);
  });

  it.each([
    ['is small', { amount: -200 }],
    ['is a loan’s, a bill’s or cash', { settled: true }],
    ['was longer ago than the averages look', { date: new Date('2025-11-08') }],
    ['is saved for a goal', { type: 'GOAL' }],
    ['is money back from spending', { amount: 900 }],
    ['goes to someone who is paid often', { payee: 'food' }],
  ])('leaves alone what %s', (_, over) => {
    expect(ask([...two, { ...sofa, ...over }])).toEqual([]);
  });

  it('leaves alone what comes back each year', () => {
    const before = entry('2025-10-14', -850, { payee: 'other insurer' });
    expect(ask([...two, sofa, before])).toEqual([]);
    // Elsewhere, or not alike, it is not the same
    expect(
      ask([
        ...two,
        sofa,
        { ...before, categoryId: 'car' },
        { ...before, id: 'small', amount: -300 },
      ]).map((s) => s.transaction.id),
    ).toEqual(['sofa']);
    expect(
      ask([
        ...two,
        { ...sofa, payee: 'insurer', categoryId: null },
        { ...before, payee: 'insurer', categoryId: 'car' },
      ]),
    ).toEqual([]);
  });

  it('leaves alone what happens every now and then', () => {
    const trips = ['2026-02-01', '2026-06-01', '2026-10-01'].map((d) =>
      entry(d, -900, { categoryId: 'travel' }),
    );
    expect(ask([...two, ...trips])).toEqual([]);
    expect(ask([...two, ...trips.slice(1)])).toHaveLength(2);
  });

  it('says so when it could be a yearly one, and only asks when it is large', () => {
    const one = usual('2026-01', 12);
    expect(ask([...one, sofa], '2026-01')).toMatchObject([
      { transaction: { id: 'sofa' }, unsure: true },
    ]);
    expect(ask([...one, { ...sofa, amount: -400 }], '2026-01')).toEqual([]);
    expect(ask([...two, { ...sofa, amount: -400 }])).toHaveLength(1);
  });

  it('waits until it knows what is usual', () => {
    expect(ask([...usual('2026-08', 5), sofa], '2026-08')).toEqual([]);
  });

  it('asks about money that came in, and about the largest first', () => {
    const inheritance = entry('2026-09-01', 7000, {
      id: 'in',
      categoryId: null,
      type: null,
    });
    const found = ask([...two, sofa, inheritance]);
    expect(found).toMatchObject([
      { transaction: { id: 'in' }, usual: 2000 },
      { transaction: { id: 'sofa' }, usual: 1000 },
    ]);
  });
});
