import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/client';
import { GoalPaymentsService } from './goal-payments.service';

const Decimal = Prisma.Decimal;
const now = new Date('2027-03-20T12:00:00Z');
const date = (day: string) => new Date(`${day}T00:00:00.000Z`);
const matches = (row: any, where: any): boolean =>
  Object.entries(where).every(([key, want]: [string, any]) => {
    if (key === 'OR') return want.some((w: any) => matches(row, w));
    if (want && typeof want === 'object' && 'not' in want) {
      return row[key] !== want.not;
    }
    if (want && typeof want === 'object' && 'startsWith' in want) {
      return row[key].startsWith(want.startsWith);
    }
    return row[key] === want;
  });

describe('GoalPaymentsService', () => {
  let goals: any[];
  let dismissed: any[];
  let typed: { key: string; value: string } | null;
  let followed: number;
  const money = [
    'targetAmount',
    'savedAmount',
    'paidAmount',
    'paidFromSavings',
  ];
  const put = (row: any, data: any) => {
    for (const [key, value] of Object.entries(data)) {
      if (value === undefined) continue;
      row[key] =
        money.includes(key) && value !== null
          ? new Decimal(value as number)
          : value;
    }
    return row;
  };
  const add = (over: any = {}) => {
    const row = put(
      {
        id: `g${goals.length + 1}`,
        profileId: 'p1',
        name: 'Goal',
        category: null,
        categoryId: null,
        loanId: null,
        recurringId: null,
        cushionMonths: null,
        cushionEssential: false,
        paidOn: null,
        paidAmount: null,
        paidFromSavings: null,
        startDate: date('2026-04-01'),
        targetDate: null,
        savedAmount: new Decimal(0),
        createdAt: new Date(goals.length),
      },
      over,
    );
    goals.push(row);
    return row;
  };
  const prisma: any = {
    savingsGoal: {
      // Copies, as from a database
      findMany: async ({ where }: any) =>
        goals.filter((g) => matches(g, where)).map((g) => ({ ...g })),
      findFirst: async ({ where }: any) => {
        const found = goals.find((g) => matches(g, where));
        return found ? { ...found } : null;
      },
      create: async ({ data }: any) => add(data),
      update: async ({ where, data }: any) =>
        put(
          goals.find((g) => g.id === where.id),
          data,
        ),
      delete: async ({ where }: any) => {
        goals = goals.filter((g) => g.id !== where.id);
      },
    },
    dismissedSuggestion: {
      findMany: async ({ where }: any) =>
        dismissed.filter((d) => matches(d, where)),
      upsert: async ({ create }: any) => dismissed.push(create),
    },
    account: { count: async () => followed },
    investment: { count: async () => 0 },
    setting: {
      findUnique: async () => typed,
      update: async ({ data }: any) => Object.assign(typed!, data),
    },
    $transaction: async (run: any) => run(prisma),
  };
  const loans = { lastPayments: jest.fn() };
  const bills = { getBills: jest.fn() };
  const costs = { latest: jest.fn() };
  const service = new GoalPaymentsService(
    prisma,
    loans as never,
    bills as never,
    costs as never,
  );

  const car = (over: object = {}) => ({
    id: 'car',
    name: 'Car',
    amount: 7000,
    endsOn: '2028-06-01',
    paidOff: false,
    paidBy: null,
    ...over,
  });
  const paid = (id: string, day: string, amount: number) => ({
    id,
    day,
    amount,
    description: 'RECIBO',
  });
  const insurance = (over: object = {}) => ({
    id: 'ins',
    name: 'Insurance',
    amount: 600,
    due: '2027-04-10',
    over: false,
    seldom: true,
    large: true,
    early: 146,
    payments: [paid('old', '2026-04-09', 580)],
    ...over,
  });
  /** The insurance of 2027 was paid; the next one is due a year later. */
  const paidInsurance = (amount = 620) =>
    insurance({
      amount,
      due: '2028-04-10',
      payments: [
        paid('new', '2027-03-18', amount),
        paid('old', '2026-04-09', 580),
      ],
    });
  const figures = async () =>
    (await service.active('p1', now)).map((g) => [
      g.name,
      g.targetAmount.toNumber(),
      g.targetDate?.toISOString().slice(0, 10),
    ]);

  beforeEach(() => {
    goals = [];
    dismissed = [];
    typed = null;
    followed = 1;
    loans.lastPayments.mockResolvedValue([car()]);
    bills.getBills.mockResolvedValue([insurance()]);
  });

  describe('a goal that follows one', () => {
    it('takes its amount and day from there, whatever is stored', async () => {
      await service.follow({ loanId: 'car' }, 'p1', now);
      expect(await figures()).toEqual([['Car', 7000, '2028-06-01']]);
      // An early repayment made the loan end sooner
      loans.lastPayments.mockResolvedValue([
        car({ amount: 6500, endsOn: '2027-12-01' }),
      ]);
      expect(await figures()).toEqual([['Car', 6500, '2027-12-01']]);
    });

    it('is put among the others by the day it is due', async () => {
      add({ name: 'Trip', targetAmount: 900, targetDate: date('2027-08-01') });
      await service.follow({ loanId: 'car' }, 'p1', now);
      await service.follow({ recurringId: 'ins' }, 'p1', now);
      expect((await figures()).map(([name]) => name)).toEqual([
        'Insurance',
        'Trip',
        'Car',
      ]);
    });

    it('leaves the loans and bills alone when no goal follows one', async () => {
      add({ name: 'Trip', targetAmount: 900 });
      loans.lastPayments.mockClear();
      expect(await service.active('p1', now)).toMatchObject([
        { name: 'Trip', follows: null, payment: null, settled: false },
      ]);
      expect(loans.lastPayments).not.toHaveBeenCalled();
    });

    it('is refused twice, for nothing, for both, and for what is over', async () => {
      await service.follow({ loanId: 'car' }, 'p1', now);
      const refused = [
        [{ loanId: 'car' }, 'There is already a goal for it'],
        [{}, 'Say which loan or bill it is for'],
        [
          { loanId: 'car', recurringId: 'ins' },
          'Say which loan or bill it is for',
        ],
        [{ loanId: 'gone' }, 'There is no such payment to save for'],
      ] as const;
      for (const [dto, why] of refused) {
        await expect(service.follow(dto, 'p1', now)).rejects.toThrow(why);
      }
      bills.getBills.mockResolvedValue([insurance({ over: true })]);
      await expect(
        service.follow({ recurringId: 'ins' }, 'p1', now),
      ).rejects.toThrow('There is nothing left to pay');
      expect(goals).toHaveLength(1);
    });

    it('keeps what it had once it no longer follows, and is not offered again', async () => {
      const { id } = await service.follow({ loanId: 'car' }, 'p1', now);
      loans.lastPayments.mockResolvedValue([car({ amount: 6500 })]);
      await service.unfollow(id, 'p1', now);
      loans.lastPayments.mockResolvedValue([car({ amount: 1 })]);
      expect(await figures()).toEqual([['Car', 6500, '2028-06-01']]);
      expect(dismissed).toEqual([
        { profileId: 'p1', key: 'goal-new|loan|car' },
      ]);
      await expect(service.unfollow(id, 'p1', now)).rejects.toThrow(
        'This goal does not follow a payment',
      );
    });

    it('goes on by itself when the loan is removed', async () => {
      await service.follow({ loanId: 'car' }, 'p1', now);
      goals[0].loanId = null; // what the database does
      loans.lastPayments.mockResolvedValue([]);
      expect(await figures()).toEqual([['Car', 7000, '2028-06-01']]);
    });
  });

  describe('suggested', () => {
    const suggested = async () =>
      (await service.overview('p1', now)).suggested.map((s) => s.name);

    it('are the last payment of a loan and large bills that come seldom', async () => {
      bills.getBills.mockResolvedValue([
        insurance(),
        insurance({ id: 'rent', name: 'Rent', seldom: false }),
        insurance({ id: 'domain', name: 'Domain', large: false }),
        insurance({ id: 'gone', name: 'Gone', over: true }),
        insurance({ id: 'late', name: 'Late', due: '2027-03-20' }),
      ]);
      expect(await suggested()).toEqual(['Car', 'Insurance']);
    });

    it('are not what has or had a goal', async () => {
      await service.follow({ recurringId: 'ins' }, 'p1', now);
      goals.push({ ...goals[0], id: 'x', recurringId: null, loanId: 'car' });
      goals[1].paidOn = '2027-01-01';
      expect(await suggested()).toEqual([]);
    });
  });

  describe('once a bill is paid', () => {
    beforeEach(async () => {
      await service.follow({ recurringId: 'ins' }, 'p1', now);
      put(goals[0], { savedAmount: 650 });
      bills.getBills.mockResolvedValue([paidInsurance()]);
    });

    it('asks first, with what was paid', async () => {
      const [goal] = await service.active('p1', now);
      expect(goal).toMatchObject({
        payment: { id: 'new', amount: 620, key: 'goal-paid|g1|new' },
        settled: true,
      });
      expect(goal.targetAmount.toNumber()).toBe(620);
      expect(goals[0].savedAmount.toNumber()).toBe(650);
    });

    it('keeps it as paid and starts again with what is left', async () => {
      const { paidId } = await service.markPaid(
        'g1',
        { paymentId: 'new' },
        'p1',
        now,
      );
      expect(await service.paid('p1')).toEqual([
        {
          id: paidId,
          name: 'Insurance',
          kind: 'bill',
          paidOn: '2027-03-18',
          amount: 620,
          fromSavings: 620,
          latest: true,
        },
      ]);
      const active = await service.active('p1', now);
      expect(active).toMatchObject([
        {
          id: 'g1',
          payment: null,
          settled: false,
          startDate: date('2027-03-18'),
        },
      ]);
      expect(active[0].savedAmount.toNumber()).toBe(30);
      expect(await figures()).toEqual([['Insurance', 620, '2028-04-10']]);
    });

    it('takes no more than was saved', async () => {
      put(goals[0], { savedAmount: 200 });
      await service.markPaid('g1', { paymentId: 'new' }, 'p1', now);
      expect(await service.paid('p1')).toMatchObject([
        { amount: 620, fromSavings: 200 },
      ]);
      expect(goals[0].savedAmount.toNumber()).toBe(0);
    });

    it('keeps the savings when other money paid it, and says so', async () => {
      const no = { paymentId: 'new', fromSavings: false };
      const { paidId } = await service.markPaid('g1', no, 'p1', now);
      expect(await service.paid('p1')).toMatchObject([
        { amount: 620, fromSavings: 0 },
      ]);
      expect(goals[0].savedAmount.toNumber()).toBe(650);
      expect(await figures()).toEqual([['Insurance', 620, '2028-04-10']]);
      await service.markUnpaid(paidId, 'p1');
      expect(goals[0].savedAmount.toNumber()).toBe(650);
    });

    it('goes on to the next one when that payment is not it', async () => {
      dismissed.push({ profileId: 'p1', key: 'goal-paid|g1|new' });
      const [goal] = await service.active('p1', now);
      expect(goal).toMatchObject({ payment: null, settled: false });
      expect(goal.savedAmount.toNumber()).toBe(650);
      expect(await figures()).toEqual([['Insurance', 620, '2028-04-10']]);
    });

    it('can be taken back, the latest one first', async () => {
      const first = await service.markPaid(
        'g1',
        { paymentId: 'new' },
        'p1',
        now,
      );
      const back = await service.markUnpaid(first.paidId, 'p1');
      expect(back).toEqual({ id: 'g1' });
      expect(goals).toHaveLength(1);
      expect(goals[0].savedAmount.toNumber()).toBe(650);
      expect((await service.active('p1', now))[0].payment?.id).toBe('new');

      const again = await service.markPaid(
        'g1',
        { paymentId: 'new' },
        'p1',
        now,
      );
      add({ recurringId: 'ins', paidOn: '2028-04-10', paidAmount: 630 });
      expect((await service.paid('p1')).map((p) => p.latest).sort()).toEqual([
        false,
        true,
      ]);
      await expect(service.markUnpaid(again.paidId, 'p1')).rejects.toThrow(
        'Only the latest one can be taken back',
      );
    });

    it('refuses a payment that is no longer the one', async () => {
      await expect(
        service.markPaid('g1', { paymentId: 'old' }, 'p1', now),
      ).rejects.toThrow('The payment has changed');
      await expect(service.markPaid('g1', {}, 'p1', now)).rejects.toThrow(
        'The payment has changed',
      );
      await expect(
        service.markPaid('g1', { paymentId: 'new' }, 'p2', now),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('once a loan is paid off', () => {
    const over = (over: object = {}) =>
      car({
        paidOff: true,
        paidBy: paid('last', '2027-03-15', 7000),
        endsOn: '2027-03-15',
        ...over,
      });
    beforeEach(async () => {
      await service.follow({ loanId: 'car' }, 'p1', now);
      put(goals[0], { savedAmount: 7000 });
    });

    it('becomes the record itself', async () => {
      loans.lastPayments.mockResolvedValue([over()]);
      expect(
        await service.markPaid('g1', { paymentId: 'last' }, 'p1', now),
      ).toEqual({
        paidId: 'g1',
      });
      expect(await service.active('p1', now)).toEqual([]);
      expect(await service.paid('p1')).toMatchObject([
        { id: 'g1', kind: 'loan', amount: 7000, fromSavings: 7000 },
      ]);
      await service.markUnpaid('g1', 'p1');
      expect(goals[0]).toMatchObject({ paidOn: null, paidAmount: null });
      expect(goals[0].savedAmount.toNumber()).toBe(7000);
    });

    it('gives its savings back when other money paid it, and takes them again', async () => {
      loans.lastPayments.mockResolvedValue([over()]);
      const no = { paymentId: 'last', fromSavings: false };
      await service.markPaid('g1', no, 'p1', now);
      expect(await service.active('p1', now)).toEqual([]);
      expect(await service.paid('p1')).toMatchObject([
        { amount: 7000, fromSavings: 0 },
      ]);
      await service.markUnpaid('g1', 'p1');
      const [goal] = await service.active('p1', now);
      expect(goal.savedAmount.toNumber()).toBe(7000);
    });

    it('can be closed without the payment, but not before it ends', async () => {
      await expect(
        service.markPaid('g1', {}, 'p1', now),
      ).rejects.toBeInstanceOf(BadRequestException);
      loans.lastPayments.mockResolvedValue([over({ paidBy: null })]);
      expect(await service.active('p1', now)).toMatchObject([
        { payment: null, settled: true },
      ]);
      await service.markPaid('g1', {}, 'p1', now);
      expect(await service.paid('p1')).toMatchObject([
        { paidOn: '2027-03-15', amount: 7000 },
      ]);
    });
  });

  describe('a total the user types in', () => {
    beforeEach(async () => {
      typed = { key: 'k', value: '5000' };
      followed = 0;
      await service.follow({ recurringId: 'ins' }, 'p1', now);
      put(goals[0], { savedAmount: 600 });
      bills.getBills.mockResolvedValue([paidInsurance()]);
    });

    it('goes down with what was paid from it, and back up', async () => {
      const { paidId } = await service.markPaid(
        'g1',
        { paymentId: 'new' },
        'p1',
        now,
      );
      expect(typed!.value).toBe('4400');
      await service.markUnpaid(paidId, 'p1');
      expect(typed!.value).toBe('5000');
    });

    it('is left alone when accounts say what there is', async () => {
      followed = 2;
      await service.markPaid('g1', { paymentId: 'new' }, 'p1', now);
      expect(typed!.value).toBe('5000');
    });
  });

  describe('for the safety cushion', () => {
    const cushion = (over: object = {}) =>
      add({
        name: 'Cushion',
        targetAmount: 5000,
        isEvergreen: true,
        targetMonths: 24,
        cushionMonths: 6,
        ...over,
      });
    beforeEach(() => {
      costs.latest.mockReset();
      costs.latest.mockResolvedValue({ all: 120050, essential: 80000 });
    });

    it('needs what so many months cost now', async () => {
      cushion();
      add({ targetAmount: 900 });
      const [all, other] = await service.active('p1', now);
      expect(all.targetAmount.toNumber()).toBe(7203);
      expect(all).toMatchObject({ follows: null, settled: false });
      expect(other.targetAmount.toNumber()).toBe(900);

      goals[0].cushionEssential = true;
      const [essential] = await service.active('p1', now);
      expect(essential.targetAmount.toNumber()).toBe(4800);
    });

    it('keeps the amount it had while that is not known', async () => {
      cushion({ cushionEssential: true });
      costs.latest.mockResolvedValue({ all: 120050, essential: null });
      const [goal] = await service.active('p1', now);
      expect(goal.targetAmount.toNumber()).toBe(5000);
    });

    it('does not ask what a month costs for other goals', async () => {
      add({ targetAmount: 900 });
      await service.active('p1', now);
      expect(costs.latest).not.toHaveBeenCalled();
    });

    it('is made once, and then changed', async () => {
      const { id } = await service.setCushion(
        { months: 3, essential: false, name: 'Colchón' },
        'p1',
        now,
      );
      expect(goals).toHaveLength(1);
      expect(goals[0]).toMatchObject({
        id,
        name: 'Colchón',
        cushionMonths: 3,
        cushionEssential: false,
        isEvergreen: true,
        targetMonths: 12,
        targetDate: null,
        startDate: date('2027-03-20'),
      });
      expect(goals[0].targetAmount.toNumber()).toBe(3602);

      goals[0].targetMonths = 18;
      await service.setCushion({ months: 6, essential: true }, 'p1', now);
      expect(goals).toHaveLength(1);
      expect(goals[0]).toMatchObject({
        name: 'Colchón',
        cushionMonths: 6,
        cushionEssential: true,
        targetMonths: 18,
      });
    });

    it('can be a goal there already is', async () => {
      const mine = add({
        name: 'Rainy day',
        targetAmount: 900,
        savedAmount: 400,
        targetDate: date('2027-12-01'),
      });
      await service.setCushion(
        { months: 6, essential: false, goalId: mine.id },
        'p1',
        now,
      );
      expect(goals).toHaveLength(1);
      expect(mine).toMatchObject({
        name: 'Rainy day',
        cushionMonths: 6,
        isEvergreen: true,
        targetDate: null,
      });
      expect(mine.savedAmount.toNumber()).toBe(400);
    });

    it('refuses what it cannot do', async () => {
      const set = (over: object) =>
        service.setCushion({ months: 6, essential: false, ...over }, 'p1', now);
      const bill = add({ recurringId: 'b1', targetAmount: 1 });
      await expect(set({ goalId: bill.id })).rejects.toThrow(
        'already follows a payment',
      );
      await expect(set({ goalId: 'nobody' })).rejects.toThrow(
        NotFoundException,
      );
      costs.latest.mockResolvedValue({ all: 100, essential: null });
      await expect(set({ essential: true })).rejects.toThrow(
        'Choose the essential categories first',
      );
      costs.latest.mockResolvedValue({ all: null, essential: null });
      await expect(set({ essential: true })).rejects.toThrow('enough history');
      await expect(set({})).rejects.toThrow('enough history');

      costs.latest.mockResolvedValue({ all: 100, essential: 100 });
      cushion();
      const other = add({ targetAmount: 1 });
      await expect(set({ goalId: other.id })).rejects.toThrow(
        'already a goal for the safety cushion',
      );
      expect(goals).toHaveLength(3);
    });

    it('keeps the amount of the day it no longer follows', async () => {
      const goal = cushion();
      await service.unfollow(goal.id, 'p1', now);
      expect(goal).toMatchObject({
        cushionMonths: null,
        cushionEssential: false,
        isEvergreen: true,
      });
      expect(goal.targetAmount.toNumber()).toBe(7203);
      expect(dismissed).toEqual([]);
    });
  });
});
