import { Prisma } from '../generated/client';
import { SavingsPotService } from './savings-pot.service';

const Decimal = Prisma.Decimal;

describe('SavingsPotService', () => {
  const now = new Date('2026-12-28T12:00:00Z');
  const prisma = {
    account: { findMany: jest.fn(), count: jest.fn(), updateMany: jest.fn() },
    investment: {
      findMany: jest.fn(),
      count: jest.fn(),
      updateMany: jest.fn(),
    },
    savingsGoal: { update: jest.fn() },
    setting: { findUnique: jest.fn() },
    dismissedSuggestion: { findMany: jest.fn() },
    $transaction: jest.fn(),
  };
  const netWorth = { today: jest.fn() };
  const payments = { active: jest.fn() };
  const service = new SavingsPotService(
    prisma as never,
    netWorth as never,
    payments as never,
  );

  const goal = (id: string, saved: number, target = 1000) => ({
    id,
    name: id,
    targetAmount: new Decimal(target),
    savedAmount: new Decimal(saved),
    startDate: new Date('2026-01-01'),
    targetDate: new Date('2027-06-01'),
    isEvergreen: false,
    targetMonths: null,
    settled: false,
  });
  const follow = (accounts: string[], investments: string[] = []) => {
    prisma.account.findMany.mockResolvedValue(accounts.map((id) => ({ id })));
    prisma.investment.findMany.mockResolvedValue(
      investments.map((id) => ({ id })),
    );
  };

  beforeEach(() => {
    jest.resetAllMocks();
    netWorth.today.mockResolvedValue({
      parts: [
        { kind: 'account', id: 'everyday', name: 'Everyday', values: [900] },
        { kind: 'account', id: 'savings', name: 'Savings', values: [1500.25] },
        { kind: 'card', id: 'card', name: 'Card', values: [-300] },
        { kind: 'other', id: null, name: '', values: [40] },
        { kind: 'investment', id: 'fund', name: 'Fund', values: [2000] },
      ],
    });
    payments.active.mockResolvedValue([goal('trip', 400)]);
    prisma.setting.findUnique.mockResolvedValue({ value: '5000' });
    prisma.dismissedSuggestion.findMany.mockResolvedValue([]);
    follow([]);
  });

  it('keeps the typed-in total, with nothing suggested, until told otherwise', async () => {
    const pot = await service.get('p1', now);
    expect(pot).toMatchObject({
      source: 'typed',
      total: 5000,
      assigned: 400,
      unassigned: 4600,
      division: null,
    });
    expect(prisma.setting.findUnique).toHaveBeenCalledWith({
      where: { key: 'profile_p1:goals_total_savings' },
    });
    // Neither what is owed on a card nor what belongs to no account
    expect(pot.options.map((o) => [o.kind, o.id, o.amount, o.counted])).toEqual(
      [
        ['account', 'everyday', 900, false],
        ['account', 'savings', 1500.25, false],
        ['investment', 'fund', 2000, false],
      ],
    );
  });

  it('adds up what counts as savings, and suggests how to divide the rest', async () => {
    follow(['savings']);
    expect(await service.get('p1', now)).toMatchObject({
      source: 'followed',
      total: 1500.25,
      unassigned: 1100.25,
      division: {
        key: 'savings-division|150025',
        shares: [{ goalId: 'trip', amount: 600 }],
        left: 500.25,
      },
    });
    follow(['savings'], ['fund']);
    expect(await service.get('p1', now)).toMatchObject({ total: 3500.25 });
  });

  it('says how much is missing when the goals hold more than there is', async () => {
    follow(['savings']);
    payments.active.mockResolvedValue([goal('trip', 1800, 3000)]);
    expect(await service.get('p1', now)).toMatchObject({
      unassigned: -299.75,
      division: null,
    });
  });

  it('asks again after a "not now" only once more money arrives', async () => {
    follow(['savings']);
    const declinedAt = (cents: number) =>
      prisma.dismissedSuggestion.findMany.mockResolvedValue([
        { key: `savings-division|${cents}` },
      ]);
    declinedAt(150025);
    expect((await service.get('p1', now)).division).toBeNull();
    declinedAt(149990); // a few cents of interest since
    expect((await service.get('p1', now)).division).toBeNull();
    declinedAt(120000);
    expect((await service.get('p1', now)).division).not.toBeNull();
  });

  describe('setSources', () => {
    it('counts exactly what was chosen', async () => {
      prisma.account.count.mockResolvedValue(1);
      prisma.investment.count.mockResolvedValue(0);
      await service.setSources(
        { accountIds: ['savings'], investmentIds: [] },
        'p1',
      );
      expect(prisma.account.updateMany.mock.calls).toEqual([
        [
          {
            where: {
              profileId: 'p1',
              isSavings: true,
              id: { notIn: ['savings'] },
            },
            data: { isSavings: false },
          },
        ],
        [
          {
            where: {
              profileId: 'p1',
              isSavings: false,
              id: { in: ['savings'] },
            },
            data: { isSavings: true },
          },
        ],
      ]);
    });

    it('refuses a card, or what belongs to another profile', async () => {
      prisma.account.count.mockResolvedValue(1);
      prisma.investment.count.mockResolvedValue(0);
      await expect(
        service.setSources(
          { accountIds: ['savings', 'card'], investmentIds: [] },
          'p1',
        ),
      ).rejects.toThrow('Account not found');
      await expect(
        service.setSources(
          { accountIds: ['savings'], investmentIds: ['theirs'] },
          'p1',
        ),
      ).rejects.toThrow('Investment not found');
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  describe('assign', () => {
    beforeEach(() => follow(['savings']));

    it('adds to what the goals have, and takes it out again', async () => {
      await service.assign([{ goalId: 'trip', amount: 100.1 }], 'p1');
      expect(prisma.savingsGoal.update).toHaveBeenLastCalledWith({
        where: { id: 'trip' },
        data: { savedAmount: 500.1 },
      });
      await service.assign([{ goalId: 'trip', amount: 100.1 }], 'p1', true);
      expect(prisma.savingsGoal.update).toHaveBeenLastCalledWith({
        where: { id: 'trip' },
        data: { savedAmount: 299.9 },
      });
    });

    it('never gives out more than there is', async () => {
      await expect(
        service.assign([{ goalId: 'trip', amount: 1100.26 }], 'p1'),
      ).rejects.toThrow('more than the savings no goal has yet');
      await expect(
        service.assign(
          [
            { goalId: 'trip', amount: 600 },
            { goalId: 'trip', amount: 600 },
          ],
          'p1',
        ),
      ).rejects.toThrow('more than the savings no goal has yet');
      expect(prisma.savingsGoal.update).not.toHaveBeenCalled();
      await service.assign([{ goalId: 'trip', amount: 1100.25 }], 'p1');
      expect(prisma.savingsGoal.update).toHaveBeenCalled();
    });

    it("refuses another profile's goal", async () => {
      await expect(
        service.assign(
          [
            { goalId: 'trip', amount: 1 },
            { goalId: 'theirs', amount: 1 },
          ],
          'p1',
        ),
      ).rejects.toThrow('Savings goal not found');
      expect(prisma.savingsGoal.update).not.toHaveBeenCalled();
    });
  });
});
