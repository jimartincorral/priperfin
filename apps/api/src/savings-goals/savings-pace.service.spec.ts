import { Prisma } from '../generated/client';
import { SavingsPaceService } from './savings-pace.service';

const D = (value: number) => new Prisma.Decimal(value);

describe('SavingsPaceService', () => {
  const now = new Date('2026-12-15T12:00:00Z');
  const prisma = {
    transaction: { findMany: jest.fn() },
    savingsGoal: { findMany: jest.fn() },
  };
  const pot = { get: jest.fn() };
  const payments = { active: jest.fn() };
  const service = new SavingsPaceService(
    prisma as never,
    pot as never,
    payments as never,
  );
  const tx = (day: string, amount: number, over: object = {}) => ({
    date: new Date(`${day}T00:00:00Z`),
    amount: D(amount),
    accountId: 'savings',
    investmentId: null,
    ...over,
  });
  const months = ['08', '09', '10', '11'];
  /** The money that moved, and what was marked as exceptional. */
  const recorded = (moves: object[], exceptional: object[] = []) =>
    prisma.transaction.findMany.mockImplementation(
      ({ where }: { where: { isTransfer?: boolean } }) =>
        Promise.resolve(where.isTransfer === false ? exceptional : moves),
    );

  beforeEach(() => {
    jest.resetAllMocks();
    pot.get.mockResolvedValue({
      source: 'followed',
      unassigned: 0,
      options: [
        { kind: 'account', id: 'savings', counted: true },
        { kind: 'account', id: 'everyday', counted: false },
        { kind: 'investment', id: 'fund', counted: true },
      ],
    });
    recorded(months.map((m) => tx(`2026-${m}-01`, 200)));
    prisma.savingsGoal.findMany.mockResolvedValue([]);
    payments.active.mockResolvedValue([
      {
        id: 'trip',
        name: 'Trip',
        targetAmount: D(900),
        savedAmount: D(100),
        startDate: new Date('2026-01-01'),
        targetDate: new Date('2027-02-01'),
        isEvergreen: false,
        targetMonths: null,
        follows: null,
        settled: false,
      },
    ]);
  });

  it('says nothing about savings that are typed in', async () => {
    pot.get.mockResolvedValue({ source: 'typed', options: [] });
    expect(await service.get('p1', now)).toBeNull();
    expect(prisma.transaction.findMany).not.toHaveBeenCalled();
  });

  it('says when each goal is full with what really comes in', async () => {
    const pace = await service.get('p1', now);
    // Nothing came this month yet, so its 200 are still expected
    expect(pace).toEqual({
      monthly: 200,
      months: ['09', '10', '11'].map((m) => ({
        month: `2026-${m}`,
        amount: 200,
      })),
      knownFrom: '2026-12',
      forGoals: 0,
      exceptional: { out: 0, in: 0 },
      enough: 266.67,
      goals: [
        {
          goalId: 'trip',
          ready: false,
          full: '2027-03',
          late: 1,
          short: 0,
          missed: true,
        },
      ],
    });
    expect(prisma.transaction.findMany.mock.calls[0][0].where).toEqual({
      profileId: 'p1',
      OR: [
        { accountId: { in: ['savings'] } },
        { investmentId: { in: ['fund'] } },
      ],
    });
  });

  it('counts a payment into a followed investment once, wherever it came from', async () => {
    recorded([
      ...months.map((m) => tx(`2026-${m}-01`, 200)),
      tx('2026-10-05', -500, { investmentId: 'fund' }),
      tx('2026-11-05', -300, { accountId: 'everyday', investmentId: 'fund' }),
    ]);
    expect((await service.get('p1', now))!.monthly).toBe(300);
  });

  it('leaves out what paid for a goal', async () => {
    recorded([
      ...months.map((m) => tx(`2026-${m}-01`, 200)),
      tx('2026-10-05', -450),
    ]);
    prisma.savingsGoal.findMany.mockResolvedValue([
      { paidOn: '2026-10-06', paidAmount: D(450), paidFromSavings: D(450) },
    ]);
    expect(await service.get('p1', now)).toMatchObject({
      monthly: 200,
      forGoals: 450,
    });
  });

  it('leaves out what was exceptional, and that once when a goal paid it', async () => {
    const sofa = tx('2026-10-05', -900, { splits: [] });
    const trip = tx('2026-09-20', -450, { splits: [], accountId: 'everyday' });
    recorded(
      [
        ...months.map((m) => tx(`2026-${m}-01`, 200)),
        tx('2026-10-05', -900),
        tx('2026-09-19', -450),
      ],
      [
        sofa,
        trip,
        // Only a part of this one was
        tx('2026-11-20', -80, {
          splits: [{ amount: D(-30) }],
          accountId: 'savings',
        }),
      ],
    );
    prisma.savingsGoal.findMany.mockResolvedValue([
      { paidOn: '2026-09-20', paidAmount: D(450), paidFromSavings: D(450) },
    ]);
    // The 80 was not among the moves here, so there is nothing to take off
    expect(await service.get('p1', now)).toMatchObject({
      monthly: 200,
      forGoals: 450,
      exceptional: { out: 900, in: 0 },
    });
  });

  it('waits until it knows enough', async () => {
    recorded([tx('2026-11-01', 200)]);
    expect(await service.get('p1', now)).toEqual({
      monthly: null,
      months: [],
      knownFrom: '2027-03',
      forGoals: 0,
      exceptional: { out: 0, in: 0 },
      enough: null,
      goals: [],
    });
  });
});
