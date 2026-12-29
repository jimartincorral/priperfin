import { NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/client';
import { CushionCostsService } from './cushion-costs.service';
import { CushionService } from './cushion.service';

const Decimal = Prisma.Decimal;
const now = new Date('2026-12-20T12:00:00Z');
const food = { id: 'food', type: 'EXPENSE' };
const cafes = { id: 'cafes', type: 'EXPENSE' };
const travel = { id: 'travel', type: 'EXPENSE' };

let next = 0;
const tx = (day: string, amount: number, over: object = {}) => ({
  id: `t${++next}`,
  date: new Date(`${day}T00:00:00.000Z`),
  amount: new Decimal(amount),
  loanId: null,
  category: food,
  splits: [],
  ...over,
});
const category = (id: string, over: object = {}) => ({
  id,
  name: id,
  icon: '',
  parentId: null,
  isEssential: false,
  ...over,
});

describe('CushionService', () => {
  const prisma = {
    transaction: { findFirst: jest.fn(), findMany: jest.fn() },
    category: { findMany: jest.fn(), count: jest.fn(), updateMany: jest.fn() },
    savingsGoal: { findFirst: jest.fn() },
    $transaction: jest.fn(),
  };
  const loans = { oneOffPayments: jest.fn() };
  const pot = { get: jest.fn() };
  const netWorth = { history: jest.fn() };
  const costs = new CushionCostsService(prisma as never, loans as never);
  const service = new CushionService(
    prisma as never,
    pot as never,
    netWorth as never,
    costs,
  );
  const option = (kind: string, id: string, counted: boolean) => ({
    kind,
    id,
    name: id,
    amount: 0,
    counted,
  });
  const months = ['2026-08', '2026-09', '2026-10', '2026-11'];

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.transaction.findFirst.mockResolvedValue({
      date: new Date('2026-07-20'),
    });
    prisma.transaction.findMany.mockResolvedValue(
      months.flatMap((m) => [
        tx(`${m}-03`, -300),
        tx(`${m}-10`, -100, { category: cafes }),
        tx(`${m}-15`, -200, { category: travel }),
        tx(`${m}-01`, -600, { loanId: 'l1' }),
      ]),
    );
    prisma.category.findMany.mockResolvedValue([
      category('cafes', { parentId: 'food' }),
      category('food', { isEssential: true }),
      category('travel'),
    ]);
    prisma.savingsGoal.findFirst.mockResolvedValue(null);
    loans.oneOffPayments.mockResolvedValue(new Set());
    pot.get.mockResolvedValue({
      source: 'followed',
      total: 6000,
      options: [
        option('account', 'savings', true),
        option('account', 'daily', false),
        option('investment', 'fund', true),
      ],
    });
    const part = (id: string | null, values: number[]) => ({ id, values });
    netWorth.history.mockResolvedValue({
      points: [
        '2026-07-31',
        '2026-08-31',
        '2026-09-30',
        '2026-10-31',
        '2026-11-30',
        '2026-12-20',
      ].map((day) => ({ day })),
      parts: [
        part('savings', [0, 0, 0, 1200, 2000, 5000]),
        part('daily', [9, 9, 9, 9, 9, 9]),
        part('fund', [0, 0, 0, 0, 400, 1000]),
        part(null, [1, 1, 1, 1, 1, 1]),
      ],
    });
  });

  it('says how long the savings would last, now and before', async () => {
    const found = await service.get('p1', now);
    expect(found).toMatchObject({
      source: 'followed',
      savings: 6000,
      // Food with its cafés, and the loan: 1000 of the 1200
      monthly: { all: 1200, essential: 900 },
      from: '2026-08',
      to: '2026-11',
      knownFrom: '2026-11',
      loans: 600,
      goal: null,
    });
    // From the third complete month on
    expect(found.points).toEqual([
      { day: '2026-10-31', savings: 1200, all: 1, essential: 1.3 },
      { day: '2026-11-30', savings: 2400, all: 2, essential: 2.6 },
      { day: '2026-12-20', savings: 6000, all: 5, essential: 6.6 },
    ]);
  });

  it('lists the categories with what they cost, alone and as a group', async () => {
    const { categories } = await service.get('p1', now);
    expect(
      categories.map((c) => [c.id, c.own, c.monthly, c.isEssential]),
    ).toEqual([
      ['cafes', 100, 100, false],
      ['food', 300, 400, true],
      ['travel', 200, 200, false],
    ]);
  });

  it('leaves out what does not come back or was no spending', async () => {
    const early = tx('2026-10-05', -5000, { loanId: 'l1' });
    loans.oneOffPayments.mockResolvedValue(new Set([early.id]));
    prisma.transaction.findMany.mockResolvedValue([
      early,
      tx('2026-08-01', -400, {
        splits: [
          { amount: new Decimal(-300), category: food },
          { amount: new Decimal(-100), category: { id: 's', type: 'GOAL' } },
        ],
      }),
      tx('2026-08-02', 2000, { category: { id: 'i', type: 'INCOME' } }),
      tx('2026-08-03', 50, { category: null }),
      tx('2026-08-04', -100, { category: null }),
    ]);
    const { monthly } = await service.get('p1', now);
    expect(monthly).toEqual({ all: 100, essential: 75 });
    expect(prisma.transaction.findMany.mock.calls[0][0].where).toEqual({
      profileId: 'p1',
      isTransfer: false,
      date: { gte: new Date('2026-08-01'), lt: new Date('2026-12-01') },
    });
  });

  it('leaves out what was exceptional, and says how much that was', async () => {
    const usual = await service.get('p1', now);
    expect(usual.exceptional).toBe(0);
    const rows = await prisma.transaction.findMany();
    prisma.transaction.findMany.mockResolvedValue([
      ...rows,
      tx('2026-10-08', -900, { exceptional: true }),
      tx('2026-11-08', -120, {
        splits: [
          { amount: new Decimal(-100), category: food, exceptional: true },
          { amount: new Decimal(-20), category: food, exceptional: false },
        ],
      }),
      // This month is not complete, so it is in neither
      tx('2026-12-08', -500, { exceptional: true }),
    ]);
    const marked = await service.get('p1', now);
    expect(marked.exceptional).toBe(1000);
    expect(marked.monthly.all).toBeCloseTo(usual.monthly.all! + 20 / 4, 2);
  });

  it('has no second figure until something is essential', async () => {
    prisma.category.findMany.mockResolvedValue([category('food')]);
    const { monthly, points } = await service.get('p1', now);
    expect(monthly).toEqual({ all: 1200, essential: null });
    expect(points.every((p) => p.essential === null)).toBe(true);
  });

  it('only knows today for savings that are typed in', async () => {
    pot.get.mockResolvedValue({ source: 'typed', total: 3000, options: [] });
    const { points } = await service.get('p1', now);
    expect(points).toEqual([
      { day: '2026-12-20', savings: 3000, all: 2.5, essential: 3.3 },
    ]);
    expect(netWorth.history).not.toHaveBeenCalled();
  });

  it('waits for three complete months', async () => {
    prisma.transaction.findFirst.mockResolvedValue({
      date: new Date('2026-09-02'),
    });
    expect(await service.get('p1', now)).toMatchObject({
      monthly: { all: null, essential: null },
      from: null,
      to: null,
      knownFrom: '2027-01',
      points: [],
    });
    prisma.transaction.findFirst.mockResolvedValue(null);
    prisma.transaction.findMany.mockClear();
    expect((await service.get('p1', now)).knownFrom).toBeNull();
    expect(prisma.transaction.findMany).not.toHaveBeenCalled();
  });

  it('reads no more than a year for what a month costs now', async () => {
    prisma.transaction.findFirst.mockResolvedValue({
      date: new Date('2020-01-01'),
    });
    await costs.latest('p1', now);
    expect(prisma.transaction.findMany.mock.calls[0][0].where.date.gte).toEqual(
      new Date('2025-12-01'),
    );
  });

  it('says which goal it is', async () => {
    prisma.savingsGoal.findFirst.mockResolvedValue({
      id: 'g1',
      cushionMonths: 6,
      cushionEssential: true,
    });
    expect((await service.get('p1', now)).goal).toEqual({
      id: 'g1',
      months: 6,
      essential: true,
    });
  });

  it('changes what is essential only for categories of the profile', async () => {
    prisma.category.count.mockResolvedValue(1);
    await expect(
      service.setEssentials(['food', 'other'], 'p1'),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.category.updateMany).not.toHaveBeenCalled();
    expect(prisma.category.count.mock.calls[0][0].where).toEqual({
      profileId: 'p1',
      type: 'EXPENSE',
      id: { in: ['food', 'other'] },
    });

    await service.setEssentials(['food', 'food'], 'p1');
    expect(prisma.category.updateMany.mock.calls.map(([c]) => c)).toEqual([
      {
        where: {
          profileId: 'p1',
          isEssential: true,
          id: { notIn: ['food', 'food'] },
        },
        data: { isEssential: false },
      },
      {
        where: {
          profileId: 'p1',
          isEssential: false,
          id: { in: ['food', 'food'] },
        },
        data: { isEssential: true },
      },
    ]);
  });
});
