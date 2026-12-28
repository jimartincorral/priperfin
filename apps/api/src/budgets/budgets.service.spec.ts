import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/client';
import { PrismaService } from '../prisma/prisma.service';
import { ReportsService } from '../reports/reports.service';
import { GetReportsDto } from '../reports/dto/get-reports.dto';
import { BudgetsService } from './budgets.service';

const D = (n: number) => new Prisma.Decimal(n);

const category = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  name: id,
  icon: '•',
  color: null,
  parentId: null,
  type: 'EXPENSE',
  budget: null as Prisma.Decimal | null,
  budgetPeriod: 'MONTHLY',
  budgetRolloverFrom: null as string | null,
  budgetHistory: [] as unknown[],
  ...overrides,
});

const tx = (
  date: string,
  amount: number,
  categoryId: string | null,
  overrides: Record<string, unknown> = {},
) => ({
  date: new Date(`${date}T00:00:00.000Z`),
  amount: D(amount),
  categoryId,
  accountId: 'bank',
  splits: [],
  ...overrides,
});

describe('BudgetsService', () => {
  const prisma = {
    category: { findMany: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
    categoryBudgetHistory: { deleteMany: jest.fn() },
    transaction: { findMany: jest.fn() },
    $transaction: jest.fn(),
  };
  const reports = { getPeriodSpan: jest.fn() };
  let service: BudgetsService;

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.$transaction.mockImplementation(
      (run: (client: typeof prisma) => unknown) => run(prisma),
    );
    prisma.transaction.findMany.mockResolvedValue([]);
    service = new BudgetsService(
      prisma as unknown as PrismaService,
      reports as unknown as ReportsService,
    );
  });

  const month = (overrides: Partial<GetReportsDto> = {}) =>
    ({
      filterMode: 'month',
      year: 2026,
      month: 6,
      ...overrides,
    }) as GetReportsDto;

  it('judges a group on its own spend plus its subcategories', async () => {
    prisma.category.findMany.mockResolvedValue([
      category('food', { budget: D(300) }),
      category('groceries', { parentId: 'food' }),
      category('dining', { parentId: 'food', budget: D(100) }),
      category('fun', { budget: D(80) }),
    ]);
    prisma.transaction.findMany.mockResolvedValue([
      tx('2026-06-02', -50, 'food'),
      tx('2026-06-03', -200, 'groceries'),
      tx('2026-06-04', -120, 'dining'),
      tx('2026-06-05', -20, 'fun'),
    ]);

    const report = await service.getReport(month(), 'p1');

    expect(
      report.items.map((i) => [i.id, i.spent, i.remaining, i.over]),
    ).toEqual([
      ['food', 370, -70, true],
      ['dining', 120, -20, true],
      ['fun', 20, 60, false],
    ]);
    // Dining is inside Food, so its 100 and its 120 are not added again
    expect(report.totals).toEqual({
      available: 380,
      spent: 390,
      remaining: 60,
      overCount: 2,
    });
  });

  it('counts only the interest of a loan payment', async () => {
    prisma.category.findMany.mockResolvedValue([
      category('home', { budget: D(400) }),
    ]);
    prisma.transaction.findMany.mockResolvedValue([
      { ...tx('2026-06-01', -672.93, 'home'), debtPart: D(-360.43) },
    ]);
    const [home] = (await service.getReport(month(), 'p1')).items;
    expect([home.spent, home.remaining]).toEqual([312.5, 87.5]);
    const { select } = prisma.transaction.findMany.mock.calls[0][0];
    expect(select.debtPart).toBe(true);
  });

  it('counts each part of a split, and refunds against spending', async () => {
    prisma.category.findMany.mockResolvedValue([
      category('food', { budget: D(100) }),
      category('fun', { budget: D(100) }),
    ]);
    prisma.transaction.findMany.mockResolvedValue([
      tx('2026-06-02', -90, 'food', {
        splits: [
          { amount: D(-60), categoryId: 'food' },
          { amount: D(-20), categoryId: 'fun' },
          { amount: D(-10), categoryId: null },
        ],
      }),
      tx('2026-06-09', 15, 'food'),
    ]);

    const { items } = await service.getReport(month(), 'p1');

    expect(items.map((i) => i.spent)).toEqual([45, 20]);
  });

  it('leaves yearly budgets out of a month’s sums but not of the count', async () => {
    prisma.category.findMany.mockResolvedValue([
      category('insurance', { budget: D(600), budgetPeriod: 'YEARLY' }),
      category('food', { budget: D(100) }),
    ]);
    prisma.transaction.findMany.mockResolvedValue([
      tx('2026-02-10', -650, 'insurance'),
      tx('2026-06-10', -30, 'food'),
    ]);

    const report = await service.getReport(month(), 'p1');

    expect(prisma.transaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          profileId: 'p1',
          isTransfer: false,
          date: {
            gte: new Date('2026-01-01T00:00:00.000Z'),
            lt: new Date('2026-07-01T00:00:00.000Z'),
          },
        }),
      }),
    );
    expect(report.items[0]).toMatchObject({ spent: 650, over: true });
    expect(report.totals).toEqual({
      available: 100,
      spent: 30,
      remaining: 70,
      overCount: 1,
    });

    const year = await service.getReport(
      { filterMode: 'year', year: 2026 } as GetReportsDto,
      'p1',
    );
    expect(year.totals.available).toBe(600 + 1200);
  });

  it('carries over what every account left, whatever account is shown', async () => {
    prisma.category.findMany.mockResolvedValue([
      category('food', { budget: D(100), budgetRolloverFrom: '2026-05' }),
    ]);
    prisma.transaction.findMany.mockResolvedValue([
      tx('2026-05-02', -30, 'food'),
      tx('2026-05-03', -20, 'food', { accountId: 'card' }),
      tx('2026-06-02', -10, 'food'),
      tx('2026-06-03', -40, 'food', { accountId: 'card' }),
    ]);

    const report = await service.getReport(month({ accountId: 'card' }), 'p1');

    expect(report.items[0]).toMatchObject({ carry: 50, spent: 40 });
  });

  it('uses the months of the report for an average', async () => {
    prisma.category.findMany.mockResolvedValue([
      category('food', { budget: D(100) }),
    ]);
    prisma.transaction.findMany.mockResolvedValue([
      tx('2026-04-02', -300, 'food'),
    ]);
    reports.getPeriodSpan.mockResolvedValue({
      first: new Date('2026-04-01T00:00:00.000Z'),
      months: 3,
    });

    const report = await service.getReport(
      { filterMode: 'custom', averageMonthly: true } as GetReportsDto,
      'p1',
    );

    expect(report).toMatchObject({ kind: 'average', months: 3 });
    expect(report.items[0]).toMatchObject({ budget: 100, spent: 100 });
  });

  it('compares nothing for a period a budget cannot be scaled to', async () => {
    const report = await service.getReport(
      { filterMode: 'custom' } as GetReportsDto,
      'p1',
    );
    expect(report).toMatchObject({ kind: 'none', items: [] });
    expect(prisma.category.findMany).not.toHaveBeenCalled();
  });

  describe('changes', () => {
    it('stores the budget past months keep', async () => {
      prisma.category.findFirst.mockResolvedValue(
        category('food', { budget: D(100) }),
      );
      prisma.category.update.mockImplementation(({ data }) =>
        Promise.resolve({
          id: 'food',
          ...data,
          budget: D(data.budget),
          budgetHistory: [],
        }),
      );

      const result = await service.setBudget(
        'food',
        { amount: 150, period: 'MONTHLY', rollover: true, month: '2026-06' },
        'p1',
      );

      expect(prisma.category.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'food', profileId: 'p1' } }),
      );
      expect(prisma.categoryBudgetHistory.deleteMany).toHaveBeenCalledWith({
        where: { categoryId: 'food' },
      });
      expect(prisma.category.update.mock.calls[0][0].data).toEqual({
        budget: 150,
        budgetPeriod: 'MONTHLY',
        budgetRolloverFrom: '2026-06',
        budgetHistory: {
          create: [
            {
              untilMonth: '2026-05',
              budget: 100,
              period: 'MONTHLY',
              rolloverFrom: null,
            },
          ],
        },
      });
      expect(result).toMatchObject({ budget: 150, budgetRollover: true });
    });

    it('refuses another profile’s category', async () => {
      prisma.category.findFirst.mockResolvedValue(null);
      await expect(service.restart('food', '2026-06', 'p2')).rejects.toThrow(
        NotFoundException,
      );
      expect(prisma.category.update).not.toHaveBeenCalled();
    });

    it('refuses to restart a budget that does not roll over', async () => {
      prisma.category.findFirst.mockResolvedValue(
        category('food', { budget: D(100) }),
      );
      await expect(service.restart('food', '2026-06', 'p1')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('refuses a budget on a savings category', async () => {
      prisma.category.findFirst.mockResolvedValue(
        category('trip', { type: 'GOAL' }),
      );
      await expect(
        service.setBudget(
          'trip',
          { amount: 1, period: 'MONTHLY', rollover: false, month: '2026-06' },
          'p1',
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
