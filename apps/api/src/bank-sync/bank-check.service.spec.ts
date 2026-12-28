import { BankCheckService } from './bank-check.service';

const DAY_MS = 24 * 60 * 60 * 1000;
const num = (n: number) => ({ toNumber: () => n });
const dayAgo = (n: number) =>
  new Date(Date.now() - n * DAY_MS).toISOString().slice(0, 10);

describe('BankCheckService', () => {
  let prisma: any;
  let service: BankCheckService;
  let account: any;
  let rows: any[];

  /** The bank's figures for the last days, newest last. */
  const bankSays = (...amounts: number[]) => {
    account.bankBalances = amounts.map((amount, i) => {
      const day = dayAgo(amounts.length - 1 - i);
      return { day, asOf: day, amount: num(amount), booked: true };
    });
  };
  const row = (over: any) => ({
    date: new Date(dayAgo(3)),
    description: 'Shop',
    pending: false,
    externalId: 'x',
    bankBookedOn: null,
    accountId: 'acc',
    ...over,
    amount: num(over.amount),
  });

  beforeEach(() => {
    account = {
      id: 'acc',
      name: 'Current',
      type: 'DEBIT',
      initialBalance: num(1000),
      ignoredBankDifference: null,
      monthlyBalances: [],
      lastSyncedAt: new Date(),
      syncProblem: null,
      syncProblemAt: null,
      syncProblemText: null,
      bankConnection: {
        aspspName: 'Abanca',
        validUntil: new Date(Date.now() + 90 * DAY_MS),
      },
    };
    bankSays(1000, 1000);
    rows = [];
    prisma = {
      account: {
        findMany: jest.fn(({ where }) =>
          Promise.resolve(where.profileId === 'me' ? [account] : []),
        ),
        update: jest.fn(),
        updateMany: jest.fn(({ where }) =>
          Promise.resolve({ count: where.profileId === 'me' ? 1 : 0 }),
        ),
      },
      monthlyBalance: { update: jest.fn() },
      transaction: {
        findMany: jest.fn(({ where }) => Promise.resolve(where.OR ? [] : rows)),
      },
    };
    service = new BankCheckService(prisma, {
      calculateDescriptionSimilarity: (a: string, b: string) =>
        a === b ? 100 : 0,
    } as any);
  });

  const one = async () => (await service.getAll('me'))[0];

  it('says when an account agrees with its bank', async () => {
    expect(await one()).toMatchObject({
      accountName: 'Current',
      bankName: 'Abanca',
      sync: { state: 'OK', daysLeft: 90 },
      balance: { state: 'MATCH', causes: [] },
    });
  });

  it('explains a difference, and looks for the missing one elsewhere', async () => {
    bankSays(1000, 1000, 960, 960);
    prisma.transaction.findMany.mockImplementation(({ where }: any) =>
      Promise.resolve(
        where.OR
          ? [
              row({
                id: 'cash',
                amount: -40,
                date: new Date(dayAgo(1)),
                account: null,
              }),
            ]
          : rows,
      ),
    );
    const { balance } = await one();
    expect(balance).toMatchObject({
      state: 'OFF',
      difference: -40,
      causes: [
        {
          kind: 'elsewhere',
          transactions: [{ id: 'cash', accountName: null }],
        },
      ],
    });
    const { where } = prisma.transaction.findMany.mock.calls[1][0];
    expect(where.profileId).toBe('me');
    expect(where.OR).toEqual([
      { accountId: null },
      { account: { bankAccountUid: null, id: { not: 'acc' } } },
    ]);
  });

  it('tells apart the ways a sync can stop', async () => {
    const state = async () => (await one()).sync.state;
    account.syncProblem = 'ERROR';
    account.syncProblemText = 'Bank timeout';
    expect((await one()).sync).toMatchObject({
      state: 'FAILED',
      message: 'Bank timeout',
    });
    account.syncProblem = null;
    account.bankConnection.validUntil = new Date(Date.now() + 6.5 * DAY_MS);
    expect(await state()).toBe('EXPIRING');
    account.bankConnection.validUntil = new Date(Date.now() - 1);
    expect(await state()).toBe('EXPIRED');
    account.syncProblem = 'REVOKED';
    expect(await state()).toBe('REVOKED');
    // Connected again: what happened before no longer counts.
    account.bankConnection.validUntil = new Date(Date.now() + 90 * DAY_MS);
    expect(await state()).toBe('OK');
  });

  describe('correctStart', () => {
    it("corrects the account's initial balance", async () => {
      bankSays(950, 950);
      await service.correctStart('acc', 'me', -50);
      expect(prisma.account.update).toHaveBeenCalledWith({
        where: { id: 'acc' },
        data: { initialBalance: 950 },
      });
    });

    it('corrects the month that counts today, a card the other way round', async () => {
      const month = dayAgo(0).slice(0, 7);
      const earlier = `${Number(month.slice(0, 4)) - 1}-01`;
      account.type = 'CREDIT';
      account.monthlyBalances = [{ month: earlier, balance: num(200) }];
      rows = [row({ id: 'a', amount: -10, date: new Date(dayAgo(30)) })];
      bankSays(-210, -210, -225, -225);
      await service.correctStart('acc', 'me', -15);
      expect(prisma.monthlyBalance.update).toHaveBeenCalledWith({
        where: { month_accountId: { month: earlier, accountId: 'acc' } },
        data: { balance: 215 },
      });
      expect(prisma.account.update).not.toHaveBeenCalled();
    });

    it('changes nothing when the difference is another by now', async () => {
      bankSays(950, 950);
      await expect(service.correctStart('acc', 'me', -60)).rejects.toThrow(
        'has changed',
      );
      bankSays(1000, 1000);
      await expect(service.correctStart('acc', 'me', 0)).rejects.toThrow();
      expect(prisma.account.update).not.toHaveBeenCalled();
    });

    it("is not found for another profile's account", async () => {
      await expect(service.correctStart('acc', 'you', -50)).rejects.toThrow(
        'Account not found',
      );
    });
  });

  it('leaves a difference alone, and reports it again', async () => {
    bankSays(950, 950);
    await service.ignore('acc', 'me', -50);
    expect(prisma.account.updateMany).toHaveBeenLastCalledWith({
      where: { id: 'acc', profileId: 'me' },
      data: { ignoredBankDifference: -50 },
    });
    account.ignoredBankDifference = num(-50);
    expect((await one()).balance.state).toBe('IGNORED');
    await service.ignore('acc', 'me', null);
    await expect(service.ignore('acc', 'you', null)).rejects.toThrow(
      'Account not found',
    );
  });
});
