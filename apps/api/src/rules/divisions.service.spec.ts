import { ConfigService } from '@nestjs/config';
import * as os from 'os';
import { BackupService } from '../backup/backup.service';
import type { CashService } from '../cash/cash.service';
import type { LoansService } from '../loans/loans.service';
import type { PayeesService } from '../payees/payees.service';
import { PrismaService } from '../prisma/prisma.service';
import { payeesMock } from '../test/payees-mock';
import { testDatabase } from '../test/test-database';
import { TransactionsService } from '../transactions/transactions.service';
import { DivisionsService, LEFT_WHOLE_UP_TO } from './divisions.service';
import { RuleEvaluatorService } from './rule-evaluator.service';
import { RulesService } from './rules.service';

const P = 'profile';
const BILL = 'RECIBO TELCO CASA 0042';
const PARTS = [
  { kind: 'AMOUNT' as const, value: 30, categoryId: 'mobile' },
  { kind: 'REST' as const, categoryId: 'internet' },
];

describe('DivisionsService', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let divisions: DivisionsService;
  let rules: RulesService;
  let transactions: TransactionsService;

  beforeAll(async () => {
    ({ prisma, close } = await testDatabase('divisions'));
    const evaluator = new RuleEvaluatorService();
    divisions = new DivisionsService(prisma, evaluator);
    rules = new RulesService(prisma, evaluator);
    transactions = new TransactionsService(
      prisma,
      rules,
      {
        settle: jest.fn(),
        followPayments: jest.fn(),
      } as unknown as LoansService,
      { settle: jest.fn(), follow: jest.fn() } as unknown as CashService,
      payeesMock() as unknown as PayeesService,
      divisions,
    );
  }, 60_000);
  afterAll(() => close?.());

  beforeEach(async () => {
    await prisma.profile.deleteMany();
    await prisma.profile.createMany({
      data: [P, 'other'].map((id) => ({ id, name: id, pinHash: '-' })),
    });
    await prisma.category.createMany({
      data: ['mobile', 'internet', 'bills'].map((id) => ({
        id,
        name: id,
        icon: '',
        type: 'EXPENSE' as const,
        profileId: P,
      })),
    });
  });

  let n = 0;
  /** A payment that was there before. */
  const paid = async (
    amount: number,
    day: string,
    over: Record<string, unknown> = {},
  ) =>
    (
      await prisma.transaction.create({
        data: {
          externalId: `x${++n}`,
          date: new Date(`${day}T00:00:00.000Z`),
          amount,
          description: BILL,
          profileId: P,
          createdAt: new Date(`${day}T08:00:00.000Z`),
          ...over,
        },
      })
    ).id;
  /** Payments that arrive now; the answer is their ids, as given. */
  const arrive = async (...amounts: number[]) => {
    const externalIds = amounts.map(() => `new${++n}`);
    await transactions.createMany(
      amounts.map((amount, i) => ({
        date: `2026-12-0${i + 1}T00:00:00.000Z`,
        amount,
        description: BILL,
        externalId: externalIds[i],
      })) as never,
      false,
      [],
      P,
    );
    const rows = await prisma.transaction.findMany({
      where: { externalId: { in: externalIds } },
    });
    return externalIds.map((e) => rows.find((r) => r.externalId === e)!.id);
  };
  const rule = (over: Record<string, unknown> = {}) =>
    rules.create(
      {
        name: 'Telco',
        mode: 'AUTO_APPLY',
        conditionsJson: JSON.stringify({
          operator: 'AND',
          conditions: [
            { field: 'description', operator: 'contains', value: 'telco' },
          ],
        }),
        parts: PARTS,
        ...over,
      },
      P,
    );
  const row = (id: string) =>
    prisma.transaction.findUniqueOrThrow({
      where: { id },
      include: { splits: { orderBy: { categoryId: 'desc' } } },
    });
  const splitsOf = async (id: string) =>
    Object.fromEntries(
      (await row(id)).splits.map((s) => [s.categoryId, s.amount.toNumber()]),
    );
  const before = () =>
    Promise.all(
      [-65, -66, -64, -65].map((a, i) => paid(a, `2026-0${i + 6}-03`)),
    );

  it('divides what arrives, and leaves what was there', async () => {
    const old = await before();
    const { id } = await rule();
    const [a, b] = await arrive(-65, -68.4);

    expect(await splitsOf(a)).toEqual({ mobile: -30, internet: -35 });
    expect(await splitsOf(b)).toEqual({ mobile: -30, internet: -38.4 });
    expect((await row(a)).dividedByRuleId).toBe(id);
    for (const t of old) expect(await splitsOf(t)).toEqual({});
    expect(
      await prisma.categorizationRule.findUnique({ where: { id } }),
    ).toMatchObject({ matchCount: 2, categoryId: null });
    expect(await divisions.waiting(P)).toEqual([]);
  });

  it('asks about one of another size, and does not divide it', async () => {
    await before();
    const { id } = await rule();
    const [large, small, usual] = await arrive(-140, -25, -65);

    expect(await splitsOf(large)).toEqual({});
    expect(await splitsOf(usual)).toEqual({ mobile: -30, internet: -35 });
    const [waiting] = await divisions.waiting(P);
    expect(waiting).toMatchObject({
      rule: { id, name: 'Telco' },
      typical: -65,
    });
    expect(
      waiting.transactions.map((t) => [
        t.id,
        t.usual,
        t.splits?.map((s) => s.amount) ?? null,
      ]),
    ).toEqual([
      [small, false, null],
      [large, false, [-30, -110]],
    ]);

    // The user says yes to one; the other cannot be divided like this
    expect(await divisions.divide(id, [large, small], P)).toEqual({
      transactionIds: [large],
    });
    expect(await splitsOf(large)).toEqual({ mobile: -30, internet: -110 });
    expect(await divisions.undo([large, small], P)).toEqual({ count: 1 });
    expect(await splitsOf(large)).toEqual({});
    expect((await row(large)).dividedByRuleId).toBeNull();
  });

  it('only suggests when the rule says so, until the user says no', async () => {
    await before();
    const { id } = await rule({ mode: 'SUGGEST' });
    const [a, odd] = await arrive(-65, -140);
    expect(await splitsOf(a)).toEqual({});

    const [waiting] = await divisions.waiting(P);
    expect(waiting.transactions.map((t) => t.id).sort()).toEqual(
      [a, odd].sort(),
    );
    await prisma.dismissedSuggestion.create({
      data: {
        profileId: P,
        key: `${LEFT_WHOLE_UP_TO}${id}|${waiting.newest.toISOString()}`,
      },
    });
    // The other one was a question of its own
    const open = async () =>
      (await divisions.waiting(P)).flatMap((w) =>
        w.transactions.map((t) => t.id),
      );
    expect(await open()).toEqual([odd]);
    await new Promise((r) => setTimeout(r, 5));
    const [later] = await arrive(-66);
    expect((await open()).sort()).toEqual([later, odd].sort());
  });

  it('keeps off what is booked elsewhere or was divided by hand', async () => {
    await before();
    await prisma.loan.create({
      data: {
        id: 'loan',
        name: 'Loan',
        amount: 1000,
        rate: 1,
        months: 12,
        firstPayment: '2026-01-01',
        profileId: P,
      },
    });
    const loan = await paid(-65, '2026-12-01', { loanId: 'loan' });
    const own = await paid(-65, '2026-12-02', { isTransfer: true });
    const mine = await paid(-65, '2026-12-03');
    await transactions.updateSplits(
      mine,
      {
        splits: [
          { amount: -5, categoryId: 'mobile' },
          { amount: -60, categoryId: 'bills' },
        ],
      } as never,
      P,
    );
    const { id } = await rule();
    const { transactions: list } = await divisions.payments(id, P);
    expect(list).toHaveLength(4);
    expect(list.map((t) => t.id)).not.toEqual(
      expect.arrayContaining([loan, own, mine]),
    );
    expect(await divisions.divide(id, [loan, own, mine], P)).toEqual({
      transactionIds: [],
    });
    expect(await splitsOf(mine)).toEqual({ mobile: -5, bills: -60 });
  });

  it('shows the earlier ones, and which of them stand out', async () => {
    const old = await before();
    const odd = await paid(-200, '2026-10-03');
    await paid(-12, '2026-10-04');
    const { id } = await rule();
    const { transactions: list } = await divisions.payments(id, P);
    // What it could not divide is not on offer
    expect(list.map((t) => [t.id, t.usual, t.left])).toEqual([
      [odd, false, false],
      ...[...old].reverse().map((t) => [t, true, false]),
    ]);
    expect(await divisions.waiting(P)).toEqual([]);
    await divisions.divide(id, [old[0]], P);
    expect(await splitsOf(old[0])).toEqual({ mobile: -30, internet: -35 });
  });

  it('leaves one whole that the user made whole again', async () => {
    await before();
    const { id } = await rule();
    const [a] = await arrive(-65);
    await transactions.deleteSplits(a, P);
    expect((await row(a)).dividedByRuleId).toBeNull();
    expect(await divisions.waiting(P)).toEqual([]);
    const { transactions: list } = await divisions.payments(id, P);
    expect(list.find((t) => t.id === a)?.left).toBe(true);
  });

  it('is the user’s own division once they changed it', async () => {
    await before();
    await rule();
    const [a] = await arrive(-65);
    await transactions.updateSplits(
      a,
      {
        splits: [
          { amount: -40, categoryId: 'mobile' },
          { amount: -25, categoryId: 'internet' },
        ],
      } as never,
      P,
    );
    expect((await row(a)).dividedByRuleId).toBeNull();
    expect(await divisions.undo([a], P)).toEqual({ count: 0 });
    expect(await splitsOf(a)).toEqual({ mobile: -40, internet: -25 });
  });

  it('adds up again after the amount changed', async () => {
    await before();
    await rule();
    const [byRule] = await arrive(-65);
    const byHand = await paid(-50, '2026-11-20', { description: 'SHOP' });
    await transactions.updateSplits(
      byHand,
      {
        splits: [
          { amount: -10, categoryId: 'mobile' },
          { amount: -40, categoryId: 'bills' },
        ],
      } as never,
      P,
    );
    await transactions.update(byRule, P, { amount: -70 });
    await transactions.update(byHand, P, { amount: -52.5 });
    expect(await splitsOf(byRule)).toEqual({ mobile: -30, internet: -40 });
    expect(await splitsOf(byHand)).toEqual({ mobile: -10, bills: -42.5 });

    // Nothing is left for the rest
    await transactions.update(byRule, P, { amount: -20 });
    expect(await splitsOf(byRule)).toEqual({});
    expect((await row(byRule)).dividedByRuleId).toBeNull();
  });

  it('takes the first rule that fits, next to the one for the category', async () => {
    await before();
    await rules.create(
      {
        name: 'Bills',
        mode: 'AUTO_APPLY',
        categoryId: 'bills',
        conditionsJson: JSON.stringify({
          operator: 'AND',
          conditions: [
            { field: 'description', operator: 'contains', value: 'recibo' },
          ],
        }),
      },
      P,
    );
    await rule({ priority: 1 });
    const second = await rule({
      name: 'Other',
      priority: 5,
      parts: [
        { kind: 'PERCENT', value: 10, categoryId: 'mobile' },
        { kind: 'REST', categoryId: 'bills' },
      ],
      conditionsJson: JSON.stringify({
        operator: 'AND',
        conditions: [
          { field: 'description', operator: 'contains', value: 'telco casa' },
        ],
      }),
    });
    const [a] = await arrive(-65);
    expect(await splitsOf(a)).toEqual({ mobile: -6.5, bills: -58.5 });
    expect(await row(a)).toMatchObject({ dividedByRuleId: second.id });
    expect(await divisions.forPayment(a, P)).toMatchObject({
      rule: { id: second.id, name: 'Other' },
      splits: [{ amount: -6.5 }, { amount: -58.5 }],
    });
  });

  it('knows words for a new rule when none fits', async () => {
    const [a] = await before();
    expect(await divisions.forPayment(a, P)).toEqual({
      rule: null,
      splits: null,
      words: 'recibo telco',
    });
  });

  it('is only for the rules and payments of the profile', async () => {
    const [a] = await before();
    const { id } = await rule();
    await expect(divisions.payments(id, 'other')).rejects.toThrow(/not found/);
    await expect(divisions.divide(id, [a], 'other')).rejects.toThrow();
    await expect(divisions.forPayment(a, 'other')).rejects.toThrow();
    await divisions.divide(id, [a], P);
    expect(await divisions.undo([a], 'other')).toEqual({ count: 0 });
  });

  it('keeps the parts when the rule goes, or one of its categories', async () => {
    await before();
    const { id } = await rule();
    const [a] = await arrive(-65);
    await prisma.category.delete({ where: { id: 'mobile' } });
    expect((await rules.findOne(id, P)).parts).toMatchObject([
      { kind: 'AMOUNT', categoryId: null },
      { kind: 'REST', categoryId: 'internet' },
    ]);
    await rules.remove(id, P);
    expect(await row(a)).toMatchObject({ dividedByRuleId: null });
    expect((await row(a)).splits).toHaveLength(2);
    expect(await prisma.rulePart.count()).toBe(0);
  });

  describe('rules', () => {
    it('does one thing or the other', async () => {
      const { id } = await rule({ categoryId: 'bills' });
      expect(await rules.findOne(id, P)).toMatchObject({ categoryId: null });
      await rules.update(id, P, { parts: null, categoryId: 'bills' } as never);
      expect(await rules.findOne(id, P)).toMatchObject({
        categoryId: 'bills',
        dividesSince: null,
        parts: [],
      });
      await rules.update(id, P, { parts: PARTS } as never);
      const again = await rules.findOne(id, P);
      expect(again).toMatchObject({ categoryId: null });
      expect(again.parts).toHaveLength(2);
      expect(again.dividesSince).toBeInstanceOf(Date);
    });

    it('refuses what does not add up, or is not theirs', async () => {
      const parts = (...list: object[]) => rule({ parts: list });
      await expect(parts(PARTS[1])).rejects.toThrow(/at least two/);
      await expect(parts(PARTS[0], PARTS[0])).rejects.toThrow(/Exactly one/);
      await expect(
        parts({ kind: 'AMOUNT', value: 3, categoryId: 'gone' }, PARTS[1]),
      ).rejects.toThrow(/no longer exists/);
      await rule();
      await expect(rule({ name: 'Again' })).rejects.toThrow(/similar rule/);
    });

    it('is not applied to everything at once', async () => {
      const { id } = await rule();
      await expect(rules.applyToExisting(id, P)).rejects.toThrow(
        /Choose which/,
      );
    });
  });

  it('hands the parts over when the bank brings one added by hand', async () => {
    await before();
    const manual = await transactions.create(
      {
        date: '2026-12-05T00:00:00.000Z',
        amount: -80,
        description: 'Phone and net',
      },
      P,
    );
    await transactions.updateSplits(
      manual.id,
      {
        splits: [
          { amount: -20, categoryId: 'mobile' },
          { amount: -60, categoryId: 'internet' },
        ],
      } as never,
      P,
    );
    await transactions.createMany(
      [
        {
          date: '2026-12-06T00:00:00.000Z',
          amount: -80,
          description: BILL,
          externalId: 'bank-1',
        },
      ] as never,
      true,
      [{ manualId: manual.id, importedTempId: 'import-0' }],
      P,
    );
    const merged = await prisma.transaction.findFirstOrThrow({
      where: { externalId: 'bank-1' },
    });
    expect(await splitsOf(merged.id)).toEqual({ mobile: -20, internet: -60 });
    expect(await prisma.transactionSplit.count()).toBe(2);
  });

  it('comes back from a backup, with what it divided', async () => {
    await before();
    const { id } = await rule();
    const [a] = await arrive(-65);
    const loans = { settle: jest.fn() } as unknown as LoansService;
    const cash = { settle: jest.fn() } as unknown as CashService;
    const backup = new BackupService(
      prisma,
      {
        get: (key: string) => (key === 'BACKUP_DIR' ? os.tmpdir() : undefined),
      } as unknown as ConfigService,
      loans,
      cash,
    );
    const file = JSON.parse(JSON.stringify(await backup.exportProfileData(P)));
    await rules.remove(id, P);
    await prisma.transaction.deleteMany();
    await backup.importProfileData(file, P);
    expect((await rules.findOne(id, P)).parts).toMatchObject([
      { kind: 'AMOUNT', categoryId: 'mobile' },
      { kind: 'REST', categoryId: 'internet' },
    ]);
    expect((await row(a)).dividedByRuleId).toBe(id);
    expect(await splitsOf(a)).toEqual({ mobile: -30, internet: -35 });

    // One from before v1.51 knows no parts
    for (const r of file.rules) delete r.parts;
    for (const t of file.transactions) delete t.dividedByRuleId;
    await backup.importProfileData(file, P);
    expect((await rules.findOne(id, P)).parts).toEqual([]);
  });
});
