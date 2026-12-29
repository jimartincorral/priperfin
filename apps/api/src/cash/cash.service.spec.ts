import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { LoansService } from '../loans/loans.service';
import { PrismaService } from '../prisma/prisma.service';
import type { RulesService } from '../rules/rules.service';
import { TransactionsService } from '../transactions/transactions.service';
import { CashService } from './cash.service';

/**
 * Against a real database: what matters here is which rows are in it after
 * something happened, and a mock would only repeat the code.
 */
const now = new Date('2026-12-28T10:00:00Z');
const P = 'profile';

describe('CashService', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'priperfin-cash-'));
  const url = `file:${path.join(folder, 'test.db')}`;
  const before = process.env.DATABASE_URL;
  let prisma: PrismaService;
  let cash: CashService;
  let transactions: TransactionsService;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    execFileSync(
      process.execPath,
      [
        require.resolve('prisma/build/index.js'),
        'db',
        'push',
        '--schema=prisma/schema.prisma',
      ],
      {
        cwd: path.join(__dirname, '../..'),
        env: { ...process.env, DATABASE_URL: url },
        stdio: 'pipe',
      },
    );
    prisma = new PrismaService();
    await prisma.$executeRawUnsafe('PRAGMA foreign_keys = ON;');
    cash = new CashService(prisma);
    transactions = new TransactionsService(
      prisma,
      { evaluateTransaction: () => null } as unknown as RulesService,
      {
        settle: jest.fn(),
        followPayments: jest.fn(),
      } as unknown as LoansService,
      cash,
    );
  }, 60_000);

  afterAll(async () => {
    await prisma?.$disconnect();
    if (before === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = before;
    fs.rmSync(folder, { recursive: true, force: true });
  });

  const on = (day: string) => new Date(`${day}T00:00:00.000Z`);
  const take = (
    id: string,
    day: string,
    amount: number,
    over: Record<string, unknown> = {},
  ) =>
    prisma.transaction.create({
      data: {
        id,
        date: on(day),
        amount: -amount,
        description: 'REINTEGRO CAJERO 1234',
        merchantCategoryCode: '6011',
        categoryId: 'cash',
        accountId: 'bank',
        profileId: P,
        ...over,
      },
    });

  beforeEach(async () => {
    await prisma.profile.deleteMany();
    await prisma.profile.create({
      data: { id: P, name: 'Demo', pinHash: '-' },
    });
    await prisma.category.createMany({
      data: ['cash', 'food', 'home'].map((id) => ({
        id,
        name: id,
        icon: '',
        color: '',
        profileId: P,
      })),
    });
    await prisma.account.createMany({
      data: ['bank', 'other'].map((id) => ({ id, name: id, profileId: P })),
    });
  });

  /** What each month and category counts as spending, as the reports do. */
  const spending = async () => {
    const rows = await prisma.transaction.findMany({
      where: { profileId: P, isTransfer: false },
    });
    const by: Record<string, number> = {};
    for (const r of rows) {
      const key = `${r.date.toISOString().slice(0, 7)} ${r.categoryId}`;
      by[key] = Math.round(((by[key] ?? 0) + r.amount.toNumber()) * 100) / 100;
    }
    return by;
  };
  const balance = async (accountId: string) =>
    (
      await prisma.transaction.aggregate({
        where: { accountId },
        _sum: { amount: true },
      })
    )._sum.amount?.toNumber() ?? 0;
  const make = async (over: object = {}) =>
    (
      await cash.create(
        { name: 'Ana', accountIds: ['bank'], from: '2026-01-01', ...over },
        P,
        now,
      )
    ).id;
  const wallet = async (id: string) =>
    (await cash.overview(P, now)).wallets.find((w) => w.id === id)!;

  it('takes the withdrawals in without changing any total', async () => {
    await take('a', '2026-11-10', 100);
    await take('b', '2026-12-10', 60.5, { categoryId: null });
    await take('old', '2025-12-10', 40);
    await take('shop', '2026-12-11', 20, {
      merchantCategoryCode: '5411',
      description: 'MERCADO',
      categoryId: 'food',
    });
    await take('pending', '2026-12-27', 50, { pending: true });
    const was = await spending();
    const id = await make();

    expect(await spending()).toEqual(was);
    expect(await balance(id)).toBe(0);
    expect(await wallet(id)).toMatchObject({
      name: 'Ana',
      accountIds: ['bank'],
      held: 0,
      lots: [
        { kind: 'WITHDRAWAL', day: '2026-12-10', amount: 60.5, left: 60.5 },
        { transactionId: 'a', left: 100, accountName: 'bank' },
      ],
      went: { categories: [], unexplained: 160.5 },
    });
    expect(
      await prisma.transaction.findUnique({ where: { id: 'a' } }),
    ).toMatchObject({ isTransfer: true, transferAccountId: id });
  });

  it('gives what is not explained the category of the wallet when it has none', async () => {
    await take('a', '2026-12-10', 100, { categoryId: null });
    const id = await make({ categoryId: 'home' });
    expect(await spending()).toEqual({ '2026-12 home': -100 });
    await cash.update(
      id,
      { name: 'Ana', accountIds: ['bank'], categoryId: 'cash' },
      P,
      now,
    );
    expect(await spending()).toEqual({ '2026-12 cash': -100 });
  });

  it('moves what is explained to its category, in the same month', async () => {
    await take('a', '2026-11-10', 100);
    const id = await make();
    const [lot] = (await wallet(id)).lots;
    await cash.explain(
      id,
      lot.id,
      [
        { amount: 30, categoryId: 'food', description: 'Market' },
        { amount: 20, categoryId: 'home' },
      ],
      P,
    );
    expect(await spending()).toEqual({
      '2026-11 food': -30,
      '2026-11 home': -20,
      '2026-11 cash': -50,
    });
    expect(await wallet(id)).toMatchObject({
      lots: [{ left: 50 }],
      // The same again with one tap, in the order it was entered
      lastTime: [
        { amount: 30, categoryId: 'food', description: 'Market' },
        { amount: 20, categoryId: 'home', description: 'home' },
      ],
      went: {
        categories: [
          { categoryId: 'food', amount: 30 },
          { categoryId: 'home', amount: 20 },
        ],
        unexplained: 50,
      },
    });
    await expect(
      cash.explain(id, lot.id, [{ amount: 50.01, categoryId: 'food' }], P),
    ).rejects.toThrow('not that much left');
  });

  it('takes what was paid off what is not explained', async () => {
    await take('a', '2026-12-10', 100);
    const id = await make();
    await cash.spend(
      id,
      { amount: 12.4, categoryId: 'food', day: '2026-12-20' },
      P,
    );
    expect(await spending()).toEqual({
      '2026-12 cash': -87.6,
      '2026-12 food': -12.4,
    });
    expect((await wallet(id)).often).toEqual([
      { amount: 12.4, categoryId: 'food', description: 'food' },
    ]);
  });

  it('does not count what is still in the wallet', async () => {
    await take('a', '2026-12-10', 100);
    const id = await make();
    await cash.count(id, { day: '2026-12-20', amount: 25 }, P, now);
    expect(await spending()).toEqual({ '2026-12 cash': -75 });
    expect(await balance(id)).toBe(25);
    expect(await wallet(id)).toMatchObject({
      held: 25,
      count: { day: '2026-12-20', amount: 25 },
    });
    await cash.removeCount(id, '2026-12-20', P);
    expect(await spending()).toEqual({ '2026-12 cash': -100 });
    expect(await balance(id)).toBe(0);
  });

  it('counts cash that was already there neither as spent nor as income', async () => {
    const id = await make();
    await cash.count(id, { day: '2026-12-20', amount: 40 }, P, now);
    expect(await spending()).toEqual({});
    expect(await balance(id)).toBe(40);
    await cash.count(id, { day: '2026-12-27', amount: 10 }, P, now);
    expect(await spending()).toEqual({ '2026-12 null': -30 });
    expect((await wallet(id)).lots).toMatchObject([
      { kind: 'COUNT', day: '2026-12-27', left: 30 },
    ]);
  });

  it('keeps up with whatever happens to the transactions', async () => {
    await take('a', '2026-12-10', 100);
    const id = await make();
    const [lot] = (await wallet(id)).lots;
    await cash.explain(id, lot.id, [{ amount: 40, categoryId: 'food' }], P);
    const [entry] = (await wallet(id)).entries;

    await transactions.update(entry.id, P, { amount: -55 });
    expect(await spending()).toEqual({
      '2026-12 cash': -45,
      '2026-12 food': -55,
    });
    await transactions.update('a', P, { amount: -120 });
    expect((await wallet(id)).lots[0].left).toBe(65);
    await transactions.remove(entry.id, P);
    expect(await spending()).toEqual({ '2026-12 cash': -120 });
    // Paid with money that never came in, once the withdrawal is gone
    await cash.explain(id, lot.id, [{ amount: 40, categoryId: 'food' }], P);
    await transactions.remove('a', P);
    expect(await spending()).toEqual({ '2026-12 food': -40 });
    expect(await balance(id)).toBe(0);
  });

  it('does not let what it keeps itself be changed by hand', async () => {
    await take('a', '2026-12-10', 100);
    await make();
    const kept = await prisma.transaction.findFirstOrThrow({
      where: { cashKey: { not: null } },
    });
    await expect(
      transactions.update(kept.id, P, { amount: -1 }),
    ).rejects.toThrow('not explained yet');
    await expect(transactions.remove(kept.id, P)).rejects.toThrow(
      'not explained yet',
    );
    await expect(
      transactions.createSplits(
        kept.id,
        { splits: [{ amount: -100 }] } as never,
        P,
      ),
    ).rejects.toThrow('not explained yet');
    // Only its category, which the withdrawal remembers
    await transactions.update(kept.id, P, { categoryId: 'home' } as never);
    expect(await spending()).toEqual({ '2026-12 home': -100 });
    expect(
      await prisma.transaction.findUnique({ where: { id: 'a' } }),
    ).toMatchObject({ categoryId: 'home' });
  });

  it('puts new withdrawals in by itself, and only those of its accounts', async () => {
    const id = await make();
    await transactions.createMany(
      [
        {
          date: '2026-12-22T00:00:00.000Z',
          amount: -80,
          description: 'CAJERO',
          accountId: 'bank',
          merchantCategoryCode: '6011',
        },
        {
          date: '2026-12-22T00:00:00.000Z',
          amount: -70,
          description: 'CAJERO',
          accountId: 'other',
          merchantCategoryCode: '6011',
        },
      ] as never,
      false,
      [],
      P,
      true,
    );
    expect((await wallet(id)).lots).toMatchObject([{ left: 80 }]);
    expect((await cash.overview(P, now)).found).toMatchObject([
      { accountId: 'other', withdrawals: [{ amount: 70 }] },
    ]);
  });

  it('puts one in that was entered by hand, by what was in there before', async () => {
    await take('a', '2026-12-10', 100);
    await take('b', '2026-12-05', 30);
    const id = await make();
    const enter = (description: string, amount: number) =>
      transactions.create(
        {
          date: '2026-12-28T00:00:00.000Z',
          amount,
          description,
          accountId: 'bank',
          categoryId: 'cash',
        } as never,
        P,
      );
    await enter('REINTEGRO CAJERO 9876', -70);
    await enter('MERCADO', -20);
    expect((await wallet(id)).lots.map((l) => l.left)).toEqual([70, 100, 30]);
    expect(await spending()).toEqual({ '2026-12 cash': -220 });
  });

  it('takes one out again as it was, and leaves it out', async () => {
    await take('a', '2026-12-10', 100);
    const id = await make();
    const [lot] = (await wallet(id)).lots;
    await cash.explain(id, lot.id, [{ amount: 40, categoryId: 'food' }], P);
    await cash.takeOut(['a'], P);
    expect(await cash.follow(P, now)).toBe(0);
    expect(await spending()).toEqual({ '2026-12 cash': -100 });
    expect(await prisma.transaction.count({ where: { accountId: id } })).toBe(
      0,
    );
    // And back in by hand
    await cash.put(id, ['a'], P);
    expect((await wallet(id)).lots).toMatchObject([{ left: 100 }]);
  });

  it('does the same when the transfer is undone on Expenses', async () => {
    await take('a', '2026-12-10', 100);
    const id = await make();
    const [lot] = (await wallet(id)).lots;
    await transactions.unlinkTransfer(lot.id, P);
    expect(await spending()).toEqual({ '2026-12 cash': -100 });
    expect(await balance(id)).toBe(0);
  });

  it('moves a withdrawal to another wallet with what it went on', async () => {
    await take('a', '2026-12-10', 100);
    const ana = await make();
    const ben = await make({ name: 'Ben', accountIds: ['other'] });
    const [lot] = (await wallet(ana)).lots;
    await cash.explain(ana, lot.id, [{ amount: 40, categoryId: 'food' }], P);
    await cash.put(ben, ['a'], P);
    expect((await wallet(ana)).lots).toEqual([]);
    expect(await wallet(ben)).toMatchObject({
      lots: [{ left: 60 }],
      entries: [{ amount: 40 }],
    });
    expect(await spending()).toEqual({
      '2026-12 cash': -60,
      '2026-12 food': -40,
    });
  });

  it('explains cash that was paid into the bank again', async () => {
    await take('a', '2026-12-10', 100);
    const id = await make();
    await take('in', '2026-12-15', -70, { merchantCategoryCode: null });
    await cash.put(id, ['in'], P);
    expect((await wallet(id)).lots).toMatchObject([{ left: 30 }]);
    expect(await spending()).toEqual({ '2026-12 cash': -30 });
  });

  it('leaves everything as it was when a wallet is removed', async () => {
    await take('a', '2026-11-10', 100);
    await take('b', '2026-12-10', 60, { categoryId: null });
    const was = await prisma.transaction.findMany({
      omit: { updatedAt: true },
    });
    const id = await make({ categoryId: 'home' });
    const [lot] = (await wallet(id)).lots;
    await cash.explain(id, lot.id, [{ amount: 40, categoryId: 'food' }], P);
    await cash.count(id, { day: '2026-12-20', amount: 5 }, P, now);
    await cash.remove(id, P);
    expect(
      await prisma.transaction.findMany({ omit: { updatedAt: true } }),
    ).toEqual(was);
    expect((await cash.overview(P, now)).wallets).toEqual([]);
    expect(
      await prisma.account.findUnique({ where: { id: 'bank' } }),
    ).toMatchObject({ walletId: null });
  });

  it('suggests a wallet only without one, and for more than a few', async () => {
    await take('a', '2026-10-10', 100);
    await take('b', '2026-11-10', 60);
    expect(await cash.noWallet(P, now)).toBeNull();
    await take('c', '2026-12-10', 40);
    expect(await cash.noWallet(P, now)).toEqual({
      withdrawals: 3,
      amount: 200,
      since: '2026-01-01',
    });
    await make();
    expect(await cash.noWallet(P, now)).toBeNull();
  });

  it('keeps to its own profile', async () => {
    await prisma.profile.create({
      data: { id: 'q', name: 'Other', pinHash: '-' },
    });
    await take('a', '2026-12-10', 100);
    const id = await make();
    await expect(cash.remove(id, 'q')).rejects.toThrow('Wallet not found');
    await expect(cash.takeOut(['a'], 'q')).rejects.toThrow('already used');
    await expect(
      cash.create({ name: 'X', accountIds: ['bank'], from: '2026-01-01' }, 'q'),
    ).rejects.toThrow('Account not found');
    await expect(
      cash.spend(id, { amount: 1, day: '2026-12-20' }, 'q'),
    ).rejects.toThrow('Wallet not found');
  });
});
