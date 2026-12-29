import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/client';
import { AssetCostsService } from './asset-costs.service';

const Decimal = Prisma.Decimal;
const now = new Date('2026-12-20T12:00:00Z');
const kind = (id: string, type = 'EXPENSE') => ({ id, type });

let next = 0;
const tx = (day: string, amount: number, over: object = {}) => ({
  id: `t${++next}`,
  date: new Date(`${day}T00:00:00.000Z`),
  amount: new Decimal(amount),
  debtPart: null,
  description: 'x',
  loanId: null,
  assetId: null,
  assetLeftOut: false,
  merchantCategoryCode: null,
  category: null,
  splits: [],
  ...over,
});
const category = (id: string, over: object = {}) => ({
  id,
  name: id.toUpperCase(),
  icon: '*',
  parentId: null,
  assetId: null,
  isFuel: false,
  ...over,
});
const asset = (over: object = {}) => ({
  id: 'car',
  name: 'Ibiza',
  kind: 'CAR',
  yearlyChange: null,
  values: [
    { day: '2025-12-01', value: new Decimal(10000) },
    { day: '2026-12-01', value: new Decimal(8800) },
  ],
  readings: [],
  ...over,
});

describe('AssetCostsService', () => {
  const prisma = {
    asset: { findMany: jest.fn(), findFirst: jest.fn() },
    category: { findMany: jest.fn(), count: jest.fn(), updateMany: jest.fn() },
    recurringPayment: {
      findMany: jest.fn(),
      count: jest.fn(),
      updateMany: jest.fn(),
    },
    loan: { findMany: jest.fn() },
    transaction: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
    },
    odometerReading: {
      findMany: jest.fn(),
      upsert: jest.fn(),
      deleteMany: jest.fn(),
    },
    $transaction: jest.fn(),
  };
  const loans = { oneOffPayments: jest.fn() };
  const recurring = { paymentsOf: jest.fn() };
  const service = new AssetCostsService(
    prisma as never,
    loans as never,
    recurring as never,
  );

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.asset.findMany.mockResolvedValue([asset()]);
    prisma.asset.findFirst.mockResolvedValue({ id: 'car' });
    prisma.category.findMany.mockResolvedValue([
      category('fuel', { assetId: 'car', isFuel: true }),
      category('insurance'),
      category('food'),
    ]);
    prisma.recurringPayment.findMany.mockResolvedValue([
      {
        id: 'policy',
        name: 'Car policy',
        status: 'ACTIVE',
        amount: new Decimal(360),
        cadence: 'YEARLY',
        assetId: 'car',
      },
    ]);
    prisma.loan.findMany.mockResolvedValue([
      { id: 'l', name: 'Car loan', assetId: 'car' },
    ]);
    prisma.transaction.findFirst.mockResolvedValue({
      date: new Date('2025-10-15T00:00:00Z'),
    });
    const policy = tx('2026-03-01', -360, { category: kind('insurance') });
    const early = tx('2026-06-10', -1000, {
      loanId: 'l',
      debtPart: new Decimal(-1000),
    });
    prisma.transaction.findMany.mockResolvedValue([
      tx('2025-12-10', -120, { category: kind('fuel') }),
      tx('2026-11-10', -120, { category: kind('fuel') }),
      // This month is not over, but it is in this year
      tx('2026-12-10', -60, { category: kind('fuel') }),
      policy,
      tx('2026-04-01', -200, { category: kind('insurance') }),
      tx('2026-05-05', -210, { loanId: 'l', debtPart: new Decimal(-180) }),
      early,
      tx('2026-05-06', 5000, { category: kind('salary', 'INCOME') }),
      tx('2026-05-07', 70),
    ]);
    loans.oneOffPayments.mockResolvedValue(new Set([early.id]));
    recurring.paymentsOf.mockResolvedValue(new Map([[policy.id, 'policy']]));
  });

  it('adds up what was spent on it and what it lost', async () => {
    const { assets } = await service.overview('p', now);
    expect(assets[0]).toMatchObject({
      since: '2025-12-01',
      soldOn: null,
      chosen: true,
      changes: true,
      year: {
        from: '2025-12-01',
        to: '2026-11-30',
        months: 12,
        // 240 of fuel, 360 of insurance, 30 of interest, 1,200 of value
        total: 1830,
        perMonth: 152.5,
        lost: 1200,
        gained: 0,
        // 240 + 360 + 210, without the early repayment
        paidPerMonth: 67.5,
      },
      km: null,
      asks: [],
    });
    expect(
      assets[0].year!.parts.map((p) => [p.kind, p.name, p.icon, p.amount]),
    ).toEqual([
      ['bill', 'Car policy', null, 360],
      ['category', 'FUEL', '*', 240],
      ['loan', 'Car loan', null, 30],
    ]);
    expect(assets[0].years.map((y) => [y.from, y.to])).toEqual([
      ['2026-01-01', '2026-12-20'],
      ['2025-12-01', '2025-12-31'],
    ]);
    // 180 of fuel, 360, 30, and what it lost since January
    expect(assets[0].years[0].total - assets[0].years[0].lost).toBe(570);
  });

  it('looks for the payments of bills only as far as anything is recorded', async () => {
    await service.overview('p', now);
    expect(recurring.paymentsOf).toHaveBeenCalledWith('p', 15, now);
    prisma.recurringPayment.findMany.mockResolvedValue([]);
    recurring.paymentsOf.mockClear();
    await service.overview('p', now);
    expect(recurring.paymentsOf).not.toHaveBeenCalled();
  });

  it('says what each kilometre costs, and its fuel', async () => {
    prisma.asset.findMany.mockResolvedValue([
      asset({
        readings: [
          { day: '2026-12-01', km: 52000 },
          { day: '2025-12-01', km: 40000 },
        ],
      }),
    ]);
    const { assets } = await service.overview('p', now);
    const { perYear, each, fuel } = assets[0].km!;
    expect(perYear).toBeCloseTo(12000, -2);
    expect(each).toBeCloseTo(1830 / 12000, 3);
    expect(fuel).toBeCloseTo(240 / 12000, 3);
  });

  it('says what can be chosen, and what it comes to per month', async () => {
    const { categories, bills } = await service.overview('p', now);
    expect(categories.map((c) => [c.id, c.own])).toEqual([
      ['fuel', 20],
      ['insurance', 46.67],
      ['food', 0],
    ]);
    expect(bills).toEqual([
      {
        id: 'policy',
        name: 'Car policy',
        assetId: 'car',
        ended: false,
        monthly: 30,
      },
    ]);
  });

  it('has nothing to work out without a home or a car', async () => {
    prisma.asset.findMany.mockResolvedValue([]);
    expect(await service.overview('p', now)).toMatchObject({
      assets: [],
      categories: [],
      bills: [],
    });
    expect(prisma.transaction.findMany).not.toHaveBeenCalled();
  });

  it('waits when nothing is recorded yet', async () => {
    prisma.transaction.findFirst.mockResolvedValue(null);
    prisma.transaction.findMany.mockResolvedValue([]);
    const { assets } = await service.overview('p', now);
    expect(assets[0]).toMatchObject({ year: null, years: [] });
  });

  describe('setCosts', () => {
    const dto = {
      categoryIds: ['fuel', 'insurance'],
      recurringIds: ['policy'],
      fuelIds: ['fuel', 'food'],
    };

    it('replaces what was said, and only of the own ones', async () => {
      prisma.category.count.mockResolvedValue(2);
      prisma.recurringPayment.count.mockResolvedValue(1);
      await service.setCosts('car', dto, 'p');
      expect(
        prisma.category.updateMany.mock.calls.map(([args]) => args),
      ).toEqual([
        {
          where: {
            profileId: 'p',
            assetId: 'car',
            id: { notIn: ['fuel', 'insurance'] },
          },
          data: { assetId: null, isFuel: false },
        },
        {
          where: { profileId: 'p', id: { in: ['fuel', 'insurance'] } },
          data: { assetId: 'car', isFuel: false },
        },
        // Not food: it is no cost of the car
        {
          where: { profileId: 'p', id: { in: ['fuel'] } },
          data: { isFuel: true },
        },
      ]);
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    });

    it('refuses what is not there', async () => {
      prisma.category.count.mockResolvedValue(1);
      prisma.recurringPayment.count.mockResolvedValue(1);
      await expect(service.setCosts('car', dto, 'p')).rejects.toThrow(
        NotFoundException,
      );
      prisma.asset.findFirst.mockResolvedValue(null);
      await expect(service.setCosts('car', dto, 'p')).rejects.toThrow(
        'Not found among your valuables',
      );
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  describe('setPayment', () => {
    const set = (assetId: string | null, leftOut: boolean) =>
      service.setPayment('t', { assetId, leftOut }, 'p');

    it('is about one payment, or takes it back', async () => {
      prisma.transaction.findFirst.mockResolvedValue({
        isTransfer: false,
        loanId: null,
      });
      await set('car', true);
      await set(null, true);
      await set(null, false);
      expect(
        prisma.transaction.update.mock.calls.map(([args]) => args.data),
      ).toEqual([
        { assetId: 'car', assetLeftOut: false },
        { assetId: null, assetLeftOut: true },
        { assetId: null, assetLeftOut: false },
      ]);
    });

    it('is only for expenses, and only the own ones', async () => {
      for (const over of [{ isTransfer: true }, { loanId: 'l' }]) {
        prisma.transaction.findFirst.mockResolvedValue({
          isTransfer: false,
          loanId: null,
          ...over,
        });
        await expect(set('car', false)).rejects.toThrow(BadRequestException);
      }
      prisma.transaction.findFirst.mockResolvedValue(null);
      await expect(set('car', false)).rejects.toThrow(NotFoundException);
      expect(prisma.transaction.update).not.toHaveBeenCalled();
    });
  });

  describe('setReading', () => {
    beforeEach(() =>
      prisma.odometerReading.findMany.mockResolvedValue([
        { day: '2026-01-01', km: 1000 },
        { day: '2026-06-01', km: 5000 },
      ]),
    );
    const set = (day: string, km: number, was?: string) =>
      service.setReading('car', { day, km, was }, 'p');

    it('adds one, or corrects one of another day', async () => {
      await set('2026-03-01', 3000);
      await set('2026-03-02', 3000, '2026-03-20');
      expect(
        prisma.odometerReading.upsert.mock.calls.map(([args]) => [
          args.where.assetId_day.day,
          args.update,
        ]),
      ).toEqual([
        ['2026-03-01', { day: '2026-03-01', km: 3000 }],
        ['2026-03-20', { day: '2026-03-02', km: 3000 }],
      ]);
    });

    it('never goes back, nor onto another one', async () => {
      await expect(set('2026-03-01', 999)).rejects.toThrow('never goes back');
      await expect(set('2026-03-01', 5001)).rejects.toThrow('never goes back');
      await expect(set('2026-06-01', 5000, '2026-03-01')).rejects.toThrow(
        'already a reading',
      );
      expect(prisma.odometerReading.upsert).not.toHaveBeenCalled();
    });
  });
});
