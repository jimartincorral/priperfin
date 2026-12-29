import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Decimal } from '@prisma/client-runtime-utils';
import { InvestmentsService } from './investments.service';

const now = new Date('2026-12-28T10:00:00Z');
const tx = (id: string, date: string, amount: number, description: string) => ({
  id,
  date: new Date(`${date}T00:00:00.000Z`),
  amount: new Decimal(amount),
  description,
  notes: null,
  merchant: null,
  account: { id: 'a', name: 'Bank' },
});
const fund = (over: object = {}) => ({
  id: 'i1',
  name: 'Objetivo Fondo Dorado',
  openingAmount: new Decimal(0),
  openingDay: null,
  values: [],
  transactions: [],
  ...over,
});

describe('InvestmentsService', () => {
  const prisma = {
    investment: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      delete: jest.fn(),
      create: jest.fn(),
    },
    investmentValue: { upsert: jest.fn() },
    transaction: { findMany: jest.fn(), updateMany: jest.fn() },
    dismissedSuggestion: { findMany: jest.fn(), deleteMany: jest.fn() },
    $transaction: jest.fn(),
  };
  const service = new InvestmentsService(prisma as any);

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.$transaction.mockImplementation((work: unknown) =>
      typeof work === 'function'
        ? (work as (tx: unknown) => unknown)(prisma)
        : Promise.all(work as unknown[]),
    );
    prisma.investment.findFirst.mockResolvedValue({ id: 'i1' });
    prisma.dismissedSuggestion.findMany.mockResolvedValue([]);
    prisma.transaction.findMany.mockResolvedValue([]);
  });

  it('shows how each stands, with money that left an account as put in', async () => {
    prisma.investment.findMany.mockResolvedValue([
      fund({
        values: [{ day: '2026-11-30', value: new Decimal(1030) }],
        transactions: [tx('t1', '2026-10-05', -1000, 'Compra')],
      }),
    ]);
    const [view] = await service.findAll('p', now);
    expect(view).toMatchObject({
      worth: 1030,
      putIn: 1000,
      gain: 30,
      valuedOn: '2026-11-30',
      payments: [
        { id: 't1', day: '2026-10-05', amount: -1000, accountName: 'Bank' },
      ],
    });
  });

  it('proposes payments that look like it, but not those turned down', async () => {
    prisma.investment.findMany.mockResolvedValue([fund()]);
    prisma.transaction.findMany.mockResolvedValue([
      tx('t1', '2026-10-05', -1000, 'OBJETIVO FONDO DORADO'),
      tx('t2', '2026-11-05', -10, 'Objetivo Fondo Dorado, comisión'),
      tx('t3', '2026-11-06', -10, 'Mercado'),
    ]);
    prisma.dismissedSuggestion.findMany.mockResolvedValue([
      { key: 'investment-payment:i1:t2' },
    ]);
    const [view] = await service.findAll('p', now);
    expect(view.likely.map((t) => t.id)).toEqual(['t1']);
  });

  it('never offers a transfer leg, a loan, a pending or a split payment', async () => {
    await service.searchPayments('i1', 'p');
    expect(prisma.transaction.findMany.mock.calls[0][0].where).toEqual({
      profileId: 'p',
      investmentId: null,
      loanId: null,
      transferId: null,
      cashKey: null,
      pending: false,
      splits: { none: {} },
    });
  });

  it('finds payments by words and amount, whatever the accents', async () => {
    prisma.transaction.findMany.mockResolvedValue([
      tx('t1', '2026-10-05', -1000.5, 'Suscripción de fondos'),
      tx('t2', '2026-10-06', -1000.5, 'Alquiler'),
    ]);
    const ids = async (search: string) =>
      (await service.searchPayments('i1', 'p', search)).map((t) => t.id);
    expect(await ids('suscripcion FONDOS')).toEqual(['t1']);
    expect(await ids('1000,50')).toEqual(['t1', 't2']);
    expect(await ids('1000.50 alqui')).toEqual(['t2']);
  });

  it('books payments as money moved, without a category', async () => {
    prisma.transaction.updateMany.mockResolvedValue({ count: 2 });
    await service.addPayments('i1', ['t1', 't2', 't1'], 'p');
    expect(prisma.transaction.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        id: { in: ['t1', 't2'] },
        profileId: 'p',
        investmentId: null,
        transferId: null,
      }),
      data: expect.objectContaining({
        investmentId: 'i1',
        isTransfer: true,
        categoryId: null,
      }),
    });
  });

  it('books all of them or none', async () => {
    prisma.transaction.updateMany.mockResolvedValue({ count: 1 });
    await expect(
      service.addPayments('i1', ['t1', 't2'], 'p'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('gives the payments back when the investment is deleted', async () => {
    await service.remove('i1', 'p');
    expect(prisma.transaction.updateMany).toHaveBeenCalledWith({
      where: { investmentId: 'i1', profileId: 'p' },
      data: { investmentId: null, isTransfer: false },
    });
    expect(prisma.investment.delete).toHaveBeenCalledWith({
      where: { id: 'i1' },
    });
  });

  it('refuses days that do not exist or have not come', async () => {
    for (const day of ['2026-02-31', '2999-01-01']) {
      await expect(
        service.setValue('i1', { day, value: 1 }, 'p'),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
    expect(prisma.investmentValue.upsert).not.toHaveBeenCalled();
  });

  it("does not touch another profile's investment", async () => {
    prisma.investment.findFirst.mockResolvedValue(null);
    for (const attempt of [
      () => service.setValue('i1', { day: '2026-01-01', value: 1 }, 'p'),
      () => service.addPayments('i1', ['t1'], 'p'),
      () => service.searchPayments('i1', 'p'),
      () => service.update('i1', { name: 'x' }, 'p'),
      () => service.remove('i1', 'p'),
      () => service.dismissPayments('i1', ['t1'], 'p'),
    ]) {
      await expect(attempt()).rejects.toBeInstanceOf(NotFoundException);
    }
    expect(prisma.transaction.updateMany).not.toHaveBeenCalled();
    expect(prisma.investment.delete).not.toHaveBeenCalled();
  });
});
