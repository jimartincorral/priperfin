import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Decimal } from '@prisma/client-runtime-utils';
import { LoansService } from './loans.service';

const now = new Date('2026-04-15T10:00:00Z');
const tx = (
  id: string,
  date: string,
  amount: number,
  description = 'RECIBO PRESTAMO',
  over: object = {},
) => ({
  id,
  date: new Date(`${date}T00:00:00.000Z`),
  amount: new Decimal(amount),
  description,
  notes: null,
  merchant: null,
  debtPart: null,
  isTransfer: false,
  account: { id: 'a', name: 'Bank' },
  ...over,
});
/** 150,000 at 2.5 % over 25 years: 672.93, of which 312.50 interest at first. */
const loan = (over: object = {}) => ({
  id: 'l1',
  name: 'Mortgage',
  assetId: null,
  amount: new Decimal(150000),
  firstPayment: '2026-02-01',
  months: 300,
  rate: new Decimal(2.5),
  reviewMonths: null,
  firstReview: null,
  followPayments: false,
  changes: [],
  transactions: [],
  ...over,
});
const terms = {
  name: 'Mortgage',
  amount: 150000,
  firstPayment: '2026-02-01',
  months: 300,
  rate: 2.5,
};

describe('LoansService', () => {
  const prisma = {
    loan: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    loanChange: { upsert: jest.fn(), deleteMany: jest.fn() },
    asset: { findFirst: jest.fn() },
    transaction: {
      findMany: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    dismissedSuggestion: {
      findMany: jest.fn(),
      deleteMany: jest.fn(),
      upsert: jest.fn(),
    },
    $transaction: jest.fn(),
  };
  const service = new LoansService(prisma as any);
  const updates = () =>
    prisma.transaction.update.mock.calls.map(([{ where, data }]) => ({
      id: where.id,
      ...data,
    }));

  beforeEach(() => {
    jest.resetAllMocks();
    jest.useFakeTimers({ now, doNotFake: ['nextTick', 'setImmediate'] });
    prisma.$transaction.mockImplementation((work: unknown) =>
      typeof work === 'function'
        ? (work as (tx: unknown) => unknown)(prisma)
        : Promise.all(work as unknown[]),
    );
    prisma.loan.findFirst.mockResolvedValue(loan());
    prisma.loan.findUnique.mockResolvedValue(loan());
    prisma.dismissedSuggestion.findMany.mockResolvedValue([]);
    prisma.transaction.findMany.mockResolvedValue([]);
    prisma.transaction.updateMany.mockResolvedValue({ count: 1 });
  });
  afterEach(() => jest.useRealTimers());

  it('shows how each stands and what its payments were', async () => {
    prisma.loan.findMany.mockResolvedValue([
      loan({ transactions: [tx('t1', '2026-02-02', -672.93)] }),
    ]);
    prisma.transaction.findMany.mockResolvedValue([
      tx('t3', '2026-04-01', -672.93, 'Rent'),
      tx('t2', '2026-03-02', -672.93),
      tx('no', '2026-03-04', -80, 'Shop'),
    ]);
    const [view] = await service.findAll('p', now);
    expect(view).toMatchObject({
      startsOn: '2026-01-01',
      rate: 2.5,
      paymentsLeft: 297,
      endsOn: '2051-01-01',
      next: { due: '2026-05-01', amount: 672.93 },
      payments: [{ id: 't1', kind: 'payment', interest: 312.5, debt: 360.43 }],
    });
    expect(view.owed).toBeCloseTo(148916.45, 1);
    expect(view.likely.map((t) => t.id)).toEqual(['t3', 't2']);
  });

  it('does not propose again what was turned down', async () => {
    prisma.loan.findMany.mockResolvedValue([loan()]);
    prisma.transaction.findMany.mockResolvedValue([
      tx('t2', '2026-03-02', -672.93),
    ]);
    prisma.dismissedSuggestion.findMany.mockResolvedValue([
      { key: 'loan-payment:l1:t2' },
    ]);
    expect((await service.findAll('p', now))[0].likely).toEqual([]);
  });

  it('keeps with a payment what of it paid off the debt', async () => {
    prisma.loan.findUnique.mockResolvedValue(
      loan({ transactions: [tx('t1', '2026-02-02', -672.93)] }),
    );
    await service.addPayments('l1', ['t1'], 'p');
    expect(prisma.transaction.updateMany.mock.calls[0][0]).toMatchObject({
      where: {
        id: { in: ['t1'] },
        profileId: 'p',
        loanId: null,
        investmentId: null,
        transferId: null,
        pending: false,
        amount: { lt: 0 },
      },
      data: { loanId: 'l1' },
    });
    // It keeps its category, for the interest
    expect(updates()).toEqual([
      { id: 't1', debtPart: -360.43, isTransfer: false },
    ]);
  });

  it('takes one that is all debt out of the spending', async () => {
    prisma.loan.findUnique.mockResolvedValue(
      loan({
        transactions: [
          tx('p', '2026-02-01', -360.43),
          tx('i', '2026-02-01', -312.5),
        ],
      }),
    );
    await service.addPayments('l1', ['p'], 'p');
    expect(updates()).toEqual([
      {
        id: 'p',
        debtPart: -360.43,
        isTransfer: true,
        categoryId: null,
        suggestedCategoryId: null,
        suggestedByRuleId: null,
      },
      { id: 'i', debtPart: 0, isTransfer: false },
    ]);
  });

  it('writes nothing when nothing changed', async () => {
    prisma.loan.findUnique.mockResolvedValue(
      loan({
        transactions: [
          tx('t1', '2026-02-02', -672.93, 'x', {
            debtPart: new Decimal(-360.43),
          }),
        ],
      }),
    );
    await service.settle('l1');
    expect(prisma.transaction.update).not.toHaveBeenCalled();
  });

  it('adds all the payments asked for or none', async () => {
    prisma.transaction.updateMany.mockResolvedValue({ count: 1 });
    await expect(service.addPayments('l1', ['t1', 't2'], 'p')).rejects.toThrow(
      BadRequestException,
    );
    expect(prisma.transaction.update).not.toHaveBeenCalled();
  });

  it('gives payments back as the spending they were', async () => {
    await service.removePayment('l1', 't1', 'p');
    expect(prisma.transaction.updateMany.mock.calls[0][0]).toEqual({
      where: { id: 't1', loanId: 'l1', profileId: 'p' },
      data: { loanId: null, debtPart: null, isTransfer: false },
    });
    await service.remove('l1', 'p');
    expect(prisma.transaction.updateMany.mock.calls[1][0].data).toEqual({
      loanId: null,
      debtPart: null,
      isTransfer: false,
    });
  });

  it('follows new payments only when asked, and only ones that read alike', async () => {
    const first = tx('t1', '2026-02-02', -672.93);
    const arrived = [
      tx('t3', '2026-04-01', -672.93, 'Rent'),
      tx('t2', '2026-03-02', -672.93),
    ];
    prisma.transaction.findMany.mockResolvedValue(arrived);
    prisma.loan.findMany.mockResolvedValue([loan({ transactions: [first] })]);
    expect(await service.followPayments('p', now)).toBe(0);

    prisma.loan.findMany.mockResolvedValue([
      loan({ followPayments: true, transactions: [first] }),
    ]);
    expect(await service.followPayments('p', now)).toBe(1);
    expect(prisma.transaction.updateMany.mock.calls[0][0].where.id).toEqual({
      in: ['t2'],
    });
  });

  it('never makes an import fail', async () => {
    prisma.loan.findMany.mockRejectedValue(new Error('locked'));
    expect(await service.followPayments('p', now)).toBe(0);
  });

  describe('changes', () => {
    it('keep only what belongs to their kind', async () => {
      await service.setChange(
        'l1',
        { day: '2026-03-10', kind: 'EXTRA', amount: 5000, shorter: true },
        'p',
      );
      expect(prisma.loanChange.upsert.mock.calls[0][0]).toMatchObject({
        create: {
          loanId: 'l1',
          day: '2026-03-10',
          kind: 'EXTRA',
          amount: 5000,
          shorter: true,
          rate: null,
          months: null,
        },
      });
      expect(prisma.loan.findUnique).toHaveBeenCalled(); // settled
    });

    it('are refused before the loan starts, or ahead unless it is a rate', async () => {
      const extra = { kind: 'EXTRA' as const, amount: 1 };
      await expect(
        service.setChange('l1', { day: '2025-12-31', ...extra }, 'p'),
      ).rejects.toThrow('before the loan starts');
      await expect(
        service.setChange('l1', { day: '2026-06-01', ...extra }, 'p'),
      ).rejects.toThrow('has not come yet');
      await service.setChange(
        'l1',
        { day: '2026-06-01', kind: 'RATE', rate: 3 },
        'p',
      );
      expect(prisma.loanChange.upsert).toHaveBeenCalledTimes(1);
    });

    it('do not end up before a loan whose start is moved', async () => {
      prisma.loan.findFirst.mockResolvedValue(
        loan({ changes: [{ day: '2026-03-10' }] }),
      );
      await expect(
        service.update('l1', { ...terms, firstPayment: '2026-05-01' }, 'p'),
      ).rejects.toThrow('dated before it starts');
      expect(prisma.loan.update).not.toHaveBeenCalled();
    });
  });

  it('keeps a review only when both of its figures are there', async () => {
    prisma.loan.create.mockResolvedValue({ id: 'l1' });
    await service.create({ ...terms, reviewMonths: 12 }, 'p');
    expect(prisma.loan.create.mock.calls[0][0].data).toMatchObject({
      profileId: 'p',
      reviewMonths: null,
      firstReview: null,
    });
  });

  it("is about the profile's own things", async () => {
    prisma.asset.findFirst.mockResolvedValue(null);
    await expect(
      service.create({ ...terms, assetId: 'theirs' }, 'p'),
    ).rejects.toThrow(BadRequestException);
    prisma.loan.findFirst.mockResolvedValue(null);
    await expect(service.remove('l1', 'p')).rejects.toThrow(NotFoundException);
    await expect(service.update('l1', terms, 'p')).rejects.toThrow(
      NotFoundException,
    );
  });
});
