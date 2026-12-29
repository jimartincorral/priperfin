import { SpendingTrendsService } from './spending-trends.service';

const now = new Date('2026-12-15T10:00:00Z');
const category = (id: string, parentId: string | null = null) => ({
  id,
  name: id,
  icon: '',
  color: null,
  parentId,
});

function setUp(over: {
  spent?: Record<string, number[]>;
  exceptional?: Record<string, number[]>;
  firstRecorded?: string | null;
  budgets?: Record<string, object[]>;
}) {
  const prisma = {
    category: {
      findMany: jest
        .fn()
        .mockResolvedValue([
          category('dining', 'food'),
          category('empty'),
          category('food'),
        ]),
    },
  };
  const reports = {
    getMonthlySpending: jest.fn().mockResolvedValue({
      spent: new Map(Object.entries(over.spent ?? {})),
      exceptional: new Map(Object.entries(over.exceptional ?? {})),
      firstRecorded: over.firstRecorded ? new Date(over.firstRecorded) : null,
    }),
  };
  const budgets = {
    getHistory: jest
      .fn()
      .mockResolvedValue(new Map(Object.entries(over.budgets ?? {}))),
  };
  const service = new SpendingTrendsService(
    prisma as any,
    reports as any,
    budgets as any,
  );
  return { service, reports, budgets };
}

describe('spending over time', () => {
  const spent = {
    food: [10, 20, 30],
    dining: [1, 2, 3.3],
    uncategorized: [0, 5, 0],
  };

  it('gives a group the spending of its subcategories', async () => {
    const { service, reports } = setUp({ spent, firstRecorded: '2025-01-01' });
    const result = await service.spending('p', 3, undefined, now);

    expect(reports.getMonthlySpending).toHaveBeenCalledWith(
      'p',
      new Date('2026-10-01T00:00:00.000Z'),
      3,
      undefined,
    );
    expect(result.months).toEqual(['2026-10', '2026-11', '2026-12']);
    expect(result.categories.map((c) => [c.id, c.spent])).toEqual([
      ['dining', [1, 2, 3.3]],
      ['food', [11, 22, 33.3]],
    ]);
    expect(result.uncategorized).toEqual([0, 5, 0]);
    expect(result.total).toEqual([11, 27, 33.3]);
  });

  it('says what of it was exceptional, for the group too', async () => {
    const { service } = setUp({
      spent,
      exceptional: { dining: [0, 0, 3], uncategorized: [0, 5, 0] },
      firstRecorded: '2025-01-01',
    });
    const result = await service.spending('p', 3, undefined, now);
    const of = (id: string) =>
      result.categories.find((c) => c.id === id)!.exceptional;
    expect(of('dining')).toEqual([0, 0, 3]);
    expect(of('food')).toEqual([0, 0, 3]);
    expect(result.uncategorizedExceptional).toEqual([0, 5, 0]);
    expect(result.totalExceptional).toEqual([0, 5, 3]);
  });

  it('leaves out the months before anything was recorded', async () => {
    const { service } = setUp({ spent, firstRecorded: '2026-11-20' });
    const result = await service.spending('p', 3, undefined, now);
    expect(result.months).toEqual(['2026-11', '2026-12']);
    expect(result.total).toEqual([27, 33.3]);
  });

  it('copes with a new profile, and with only future transactions', async () => {
    for (const firstRecorded of [null, '2027-02-01']) {
      const { service } = setUp({ firstRecorded });
      const result = await service.spending('p', 12, undefined, now);
      expect(result).toEqual({
        months: ['2026-12'],
        total: [0],
        totalExceptional: [0],
        uncategorized: [0],
        uncategorizedExceptional: [0],
        categories: [],
      });
    }
  });

  it('gives the budget of each month, but not for a single account', async () => {
    const monthly = (amount: number | null) => ({ amount, period: 'MONTHLY' });
    const { service, budgets } = setUp({
      spent,
      firstRecorded: '2025-01-01',
      budgets: { food: [monthly(null), monthly(40), monthly(50)] },
    });
    const all = await service.spending('p', 3, undefined, now);
    expect(budgets.getHistory).toHaveBeenCalledWith('p', all.months);
    expect(all.categories.find((c) => c.id === 'food')?.budgets).toEqual([
      null,
      monthly(40),
      monthly(50),
    ]);
    const one = await service.spending('p', 3, 'acc', now);
    expect(budgets.getHistory).toHaveBeenCalledTimes(1);
    expect(one.categories.every((c) => c.budgets.length === 0)).toBe(true);
  });
});
