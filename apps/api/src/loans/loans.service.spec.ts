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
  earlyRepayment: null,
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
  finalPayment: null,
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
    loanChange: {
      upsert: jest.fn(),
      updateMany: jest.fn(),
      deleteMany: jest.fn(),
    },
    asset: { findFirst: jest.fn() },
    transaction: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    dismissedSuggestion: {
      findMany: jest.fn(),
      deleteMany: jest.fn(),
      upsert: jest.fn(),
    },
    $transaction: jest.fn(),
    untilChanged: (_key: string, work: () => Promise<unknown>) => work(),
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
      data: {
        loanId: null,
        debtPart: null,
        earlyRepayment: null,
        isTransfer: false,
      },
    });
    await service.remove('l1', 'p');
    expect(prisma.transaction.updateMany.mock.calls[1][0].data).toEqual({
      loanId: null,
      debtPart: null,
      earlyRepayment: null,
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

  describe('early repayments', () => {
    const big = (over: object = {}) =>
      tx('x', '2026-03-10', -10000, 'AMORTIZACION ANTICIPADA', over);

    it('are asked about, in the loan or not yet, with what each way comes to', async () => {
      prisma.loan.findMany.mockResolvedValue([
        loan({ transactions: [tx('t1', '2026-02-02', -672.93), big()] }),
      ]);
      prisma.transaction.findMany.mockResolvedValue([
        tx('new', '2026-04-10', -500, 'Amortizacion parcial'),
        tx('fee', '2026-04-10', -50, 'Comision amortizacion parcial'),
      ]);
      const [view] = await service.findAll('p', now);
      expect(view.questions).toEqual([
        expect.objectContaining({
          id: 'new',
          from: 'new',
          day: '2026-04-10',
          amount: 500,
          accountName: 'Bank',
          guess: null,
        }),
        expect.objectContaining({
          id: 'x',
          from: 'linked',
          description: 'AMORTIZACION ANTICIPADA',
          sooner: { amount: 672.93, endsOn: expect.stringMatching(/^204/) },
          lower: { amount: expect.any(Number), endsOn: '2051-01-01' },
        }),
      ]);
      expect(view.questions[1].lower.amount).toBeLessThan(640);
      expect(view.likely).toEqual([]);
      // It pays off the debt while nobody has answered
      expect(view.payments[1]).toMatchObject({
        kind: 'extra',
        debt: 10000,
        interest: 0,
        answer: null,
      });
      expect(view.owed).toBeCloseTo(138900, -2);
      expect(view.next!.amount).toBe(672.93);
    });

    it('lower the payment, or not, once answered', async () => {
      const as = async (earlyRepayment: string) => {
        prisma.loan.findMany.mockResolvedValue([
          loan({ transactions: [big({ earlyRepayment })] }),
        ]);
        return (await service.findAll('p', now))[0];
      };
      const lower = await as('LOWER');
      expect(lower.questions).toEqual([]);
      expect(lower.payments[0].answer).toBe('LOWER');
      expect(lower.next!.amount).toBeLessThan(640);
      expect(lower.endsOn).toBe('2051-01-01');
      const sooner = await as('SOONER');
      expect(sooner.next!.amount).toBe(672.93);
      expect(sooner.endsOn! < '2049').toBe(true);
      const no = await as('NO');
      expect(no.questions).toEqual([]);
      expect(no.payments[0]).toMatchObject({ kind: 'unknown', debt: 0 });
      expect(no.payments[0]).not.toHaveProperty('answer');
    });

    it('typed in one way are asked about when the payments say the other', async () => {
      const row = loan({
        changes: [
          {
            id: 'c',
            kind: 'EXTRA',
            day: '2026-02-10',
            amount: new Decimal(10000),
            shorter: true,
          },
        ],
        transactions: [
          tx('mar', '2026-03-01', -627.9),
          tx('apr', '2026-04-01', -627.9),
        ],
      });
      prisma.loan.findMany.mockResolvedValue([row]);
      const [view] = await service.findAll('p', now);
      expect(view.questions).toEqual([
        expect.objectContaining({ id: 'c', from: 'typed', guess: 'LOWER' }),
      ]);
      expect(Math.abs(view.questions[0].lower.amount - 627.9)).toBeLessThan(1);
      prisma.dismissedSuggestion.findMany.mockResolvedValue([
        { key: 'loan-payment:l1:c' },
      ]);
      expect((await service.findAll('p', now))[0].questions).toEqual([]);
    });

    it('keep the answer with the payment, and take it back', async () => {
      prisma.transaction.findFirst.mockResolvedValue({ id: 'x' });
      prisma.loan.findUnique.mockResolvedValue(
        loan({ transactions: [big({ earlyRepayment: 'LOWER' })] }),
      );
      await service.answer('l1', 'x', 'LOWER', 'p');
      expect(prisma.transaction.findFirst).toHaveBeenCalledWith({
        where: { id: 'x', profileId: 'p', loanId: 'l1' },
        select: { id: true },
      });
      expect(updates()).toEqual([
        { id: 'x', earlyRepayment: 'LOWER' },
        expect.objectContaining({
          id: 'x',
          debtPart: -10000,
          isTransfer: true,
        }),
      ]);
      await service.answer('l1', 'x', null, 'p');
      expect(updates()[2]).toEqual({ id: 'x', earlyRepayment: null });
      expect(prisma.dismissedSuggestion.upsert).not.toHaveBeenCalled();
    });

    it('go into the loan with their answer', async () => {
      prisma.transaction.findFirst.mockResolvedValue(null);
      prisma.loanChange.updateMany.mockResolvedValue({ count: 0 });
      await service.answer('l1', 'x', 'SOONER', 'p');
      expect(prisma.transaction.updateMany.mock.calls[0][0]).toMatchObject({
        where: { id: { in: ['x'] }, profileId: 'p', loanId: null },
        data: { loanId: 'l1', earlyRepayment: 'SOONER' },
      });
    });

    it('that were typed in are changed there', async () => {
      prisma.transaction.findFirst.mockResolvedValue(null);
      prisma.loanChange.updateMany.mockResolvedValue({ count: 1 });
      await service.answer('l1', 'c', 'LOWER', 'p');
      expect(prisma.loanChange.updateMany).toHaveBeenCalledWith({
        where: { id: 'c', loanId: 'l1', kind: 'EXTRA' },
        data: { shorter: false },
      });
      expect(prisma.transaction.updateMany).not.toHaveBeenCalled();
    });

    it('that are not one are not asked about again', async () => {
      prisma.transaction.findFirst.mockResolvedValue(null);
      const where = { profileId: 'p', key: 'loan-payment:l1:x' };
      await service.answer('l1', 'x', 'NO', 'p');
      expect(prisma.dismissedSuggestion.upsert.mock.calls[0][0]).toMatchObject({
        create: where,
      });
      expect(prisma.transaction.updateMany).not.toHaveBeenCalled();
      await service.answer('l1', 'x', null, 'p');
      expect(prisma.dismissedSuggestion.deleteMany).toHaveBeenCalledWith({
        where,
      });
    });

    it('are never added by themselves: they need an answer', async () => {
      const text = 'AMORTIZACION ANTICIPADA';
      prisma.loan.findMany.mockResolvedValue([
        loan({
          followPayments: true,
          transactions: [big({ earlyRepayment: 'LOWER' })],
        }),
      ]);
      prisma.transaction.findMany.mockResolvedValue([
        tx('again', '2026-04-10', -3000, text),
      ]);
      expect(await service.followPayments('p', now)).toBe(0);
      expect((await service.findAll('p', now))[0].questions).toHaveLength(1);
    });

    it('that were in a loan before count as what they are from the start', async () => {
      prisma.loan.findMany.mockResolvedValue([{ id: 'l1' }]);
      prisma.loan.findUnique.mockResolvedValue(loan({ transactions: [big()] }));
      await service.onApplicationBootstrap();
      expect(updates()).toEqual([
        expect.objectContaining({
          id: 'x',
          debtPart: -10000,
          isTransfer: true,
        }),
      ]);
      prisma.loan.findMany.mockRejectedValue(new Error('locked'));
      await expect(service.onApplicationBootstrap()).resolves.toBeUndefined();
    });
  });

  it('refuses a last payment larger than the loan', async () => {
    await expect(
      service.create({ ...terms, finalPayment: 150001 }, 'p'),
    ).rejects.toThrow(BadRequestException);
    prisma.loan.create.mockResolvedValue({ id: 'n' });
    await service.create({ ...terms, finalPayment: 50000 }, 'p');
    expect(prisma.loan.create.mock.calls[0][0].data.finalPayment).toBe(50000);
  });

  describe('last payments, for the goals that save for one', () => {
    /** 6,000 without interest over 4 months: 1,000 a month and 3,000 last. */
    const car = (over: object = {}) =>
      loan({
        id: 'car',
        name: 'Car',
        amount: new Decimal(6000),
        months: 4,
        rate: new Decimal(0),
        finalPayment: new Decimal(3000),
        ...over,
      });

    it('are what is agreed on the day the loan ends', async () => {
      prisma.loan.findMany.mockResolvedValue([loan(), car()]);
      expect(await service.lastPayments('p', now)).toEqual([
        {
          id: 'car',
          name: 'Car',
          amount: 3000,
          endsOn: '2026-05-01',
          paidOff: false,
          paidBy: null,
        },
      ]);
    });

    it('come with the payment that left nothing owed', async () => {
      const paid = [
        tx('t1', '2026-02-01', -1000),
        tx('t2', '2026-03-01', -1000),
        tx('t3', '2026-04-01', -1000),
        tx('t4', '2026-05-04', -3000, 'CUOTA FINAL'),
      ];
      prisma.loan.findMany.mockResolvedValue([car({ transactions: paid })]);
      const later = new Date('2026-05-10T10:00:00Z');
      expect(await service.lastPayments('p', later)).toMatchObject([
        {
          amount: 3000,
          paidOff: true,
          paidBy: { id: 't4', day: '2026-05-04', amount: 3000 },
        },
      ]);
    });

    it('and early repayments are the ones that do not come back', async () => {
      prisma.loan.findMany.mockResolvedValue([
        car({
          transactions: [
            tx('t1', '2026-02-01', -1000),
            tx('t2', '2026-03-01', -1000),
            tx('t3', '2026-04-01', -1000),
            tx('t4', '2026-05-04', -3000, 'CUOTA FINAL'),
          ],
        }),
        loan({
          transactions: [
            tx('m1', '2026-02-01', -672.93),
            tx('m2', '2026-02-20', -20000, 'AMORTIZACION ANTICIPADA'),
          ],
        }),
      ]);
      expect([...(await service.oneOffPayments('p'))]).toEqual(['t4', 'm2']);
    });

    it('come without one when none of the payments is known', async () => {
      prisma.loan.findMany.mockResolvedValue([car()]);
      const later = new Date('2026-05-10T10:00:00Z');
      expect(await service.lastPayments('p', later)).toMatchObject([
        { paidOff: true, paidBy: null, endsOn: '2026-05-01' },
      ]);
    });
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
