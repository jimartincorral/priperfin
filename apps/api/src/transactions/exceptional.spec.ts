import { ConfigService } from '@nestjs/config';
import * as os from 'os';
import { BackupService } from '../backup/backup.service';
import { BudgetsService } from '../budgets/budgets.service';
import type { CashService } from '../cash/cash.service';
import type { LoansService } from '../loans/loans.service';
import type { PayeesService } from '../payees/payees.service';
import { PrismaService } from '../prisma/prisma.service';
import { ReportsService } from '../reports/reports.service';
import { DivisionsService } from '../rules/divisions.service';
import { RuleEvaluatorService } from '../rules/rule-evaluator.service';
import { RulesService } from '../rules/rules.service';
import { CushionCostsService } from '../savings-goals/cushion-costs.service';
import { payeesMock } from '../test/payees-mock';
import { testDatabase } from '../test/test-database';
import { SpendingTrendsService } from '../trends/spending-trends.service';
import { TransactionSearchService } from './transaction-search.service';
import { TransactionsService } from './transactions.service';

const P = 'profile';
const now = new Date('2026-12-15T12:00:00Z');

/** One sofa, and what each figure makes of it once it is marked. */
describe('exceptional payments', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let transactions: TransactionsService;
  let rules: RulesService;
  let reports: ReportsService;
  let budgets: BudgetsService;
  let trends: SpendingTrendsService;
  let costs: CushionCostsService;
  let search: TransactionSearchService;
  const loans = {
    settle: jest.fn(),
    followPayments: jest.fn(),
    oneOffPayments: () => Promise.resolve(new Set()),
  } as unknown as LoansService;
  const cash = {
    settle: jest.fn(),
    follow: jest.fn(),
  } as unknown as CashService;

  beforeAll(async () => {
    ({ prisma, close } = await testDatabase('exceptional'));
    const evaluator = new RuleEvaluatorService();
    const payees = payeesMock() as unknown as PayeesService;
    rules = new RulesService(prisma, evaluator);
    transactions = new TransactionsService(
      prisma,
      rules,
      loans,
      cash,
      payees,
      new DivisionsService(prisma, evaluator),
    );
    reports = new ReportsService(prisma);
    budgets = new BudgetsService(prisma, reports);
    trends = new SpendingTrendsService(prisma, reports, budgets);
    costs = new CushionCostsService(prisma, loans);
    search = new TransactionSearchService(prisma, payees);
  }, 60_000);
  afterAll(() => close?.());

  let n = 0;
  const paid = async (
    day: string,
    amount: number,
    categoryId: string | null,
    over: Record<string, unknown> = {},
  ) =>
    (
      await prisma.transaction.create({
        data: {
          externalId: `x${++n}`,
          date: new Date(`${day}T00:00:00.000Z`),
          amount,
          description: 'SHOP',
          categoryId,
          profileId: P,
          ...over,
        },
      })
    ).id;
  const mark = (id: string, exceptional = true) =>
    transactions.update(id, P, { exceptional } as never);
  const row = (id: string) =>
    prisma.transaction.findUniqueOrThrow({
      where: { id },
      include: { splits: { orderBy: { categoryId: 'asc' } } },
    });
  const marks = async (id: string) => {
    const { exceptional, splits } = await row(id);
    return [exceptional, ...splits.map((s) => s.exceptional)];
  };
  const split = (id: string, ...parts: object[]) =>
    transactions.updateSplits(id, { splits: parts } as never, P);

  let sofa: string;
  beforeEach(async () => {
    await prisma.profile.deleteMany();
    await prisma.profile.create({ data: { id: P, name: P, pinHash: '-' } });
    await prisma.category.createMany({
      data: [
        { id: 'home', type: 'EXPENSE' as const, budget: 200 },
        { id: 'sofas', type: 'EXPENSE' as const, parentId: 'home' },
        { id: 'food', type: 'EXPENSE' as const },
        { id: 'pay', type: 'INCOME' as const },
      ].map((c) => ({ ...c, name: c.id, icon: '', profileId: P })),
    });
    for (const m of ['07', '08', '09', '10', '11']) {
      await paid(`2026-${m}-02`, 2000, 'pay');
      await paid(`2026-${m}-05`, -150, 'home');
      await paid(`2026-${m}-10`, -400, 'food');
    }
    sofa = await paid('2026-11-20', -900, 'sofas');
  });

  const flow = async () =>
    (
      await reports.getMonthlyCashFlow(P, new Date('2026-11-01T00:00:00Z'), 1)
    )[0];
  const november = { filterMode: 'month', year: 2026, month: 11 } as never;
  const budgetOf = async (id: string) =>
    (await budgets.getReport(november, P)).items.find((b) => b.id === id);

  it('counts in its month, and nowhere as something usual', async () => {
    const before = {
      month: await reports.getCategoryBreakdown(november, P),
      budget: await budgetOf('home'),
    };
    expect(before.budget).toMatchObject({ spent: 1050, exceptional: 0 });
    expect(await flow()).toMatchObject({ expenses: 1450 });
    await mark(sofa);

    // The report of the month and its budget keep every cent
    expect(await reports.getCategoryBreakdown(november, P)).toEqual(
      before.month,
    );
    expect(await budgetOf('home')).toEqual({
      ...before.budget,
      exceptional: 900,
    });
    // What says what a month usually is does not know it
    expect(await flow()).toMatchObject({
      income: 2000,
      expenses: 550,
      categories: { home: 150, food: 400 },
      exceptional: { income: 0, expenses: 900 },
    });
    const facts = await budgets.getFacts(P, '2026-11', '2026-11');
    expect(facts.find((f) => f.categoryId === 'home')!.spentIn('2026-11')).toBe(
      150,
    );
    const cost = await costs.load(P, now, 12);
    expect(cost.exceptional.reduce((a, b) => a + b)).toBe(90000);
    const over = await trends.spending(P, 12, undefined, now);
    const home = over.categories.find((c) => c.id === 'home')!;
    const at = over.months.indexOf('2026-11');
    expect(home.spent[at]).toBe(1050);
    expect(home.exceptional[at]).toBe(900);
    expect(over.totalExceptional[at]).toBe(900);

    await mark(sofa, false);
    expect(await flow()).toMatchObject({ expenses: 1450 });
    expect(await budgetOf('home')).toEqual(before.budget);
  });

  it('is for money that came in too', async () => {
    await mark(await paid('2026-11-25', 7000, 'pay'));
    await mark(await paid('2026-11-26', 500, null));
    expect(await flow()).toMatchObject({
      income: 2000,
      exceptional: { income: 7500, expenses: 0 },
    });
  });

  it('can be a part of a payment', async () => {
    await split(
      sofa,
      { amount: -850, categoryId: 'sofas', exceptional: true },
      { amount: -50, categoryId: 'food' },
    );
    // In the order of their categories: food, then sofas
    expect(await marks(sofa)).toEqual([false, false, true]);
    expect(await flow()).toMatchObject({
      expenses: 600,
      categories: { home: 150, food: 450 },
      exceptional: { expenses: 850 },
    });
    expect(await budgetOf('home')).toMatchObject({
      spent: 1000,
      exceptional: 850,
    });

    const all = await search.find({ q: '', exceptional: true }, P);
    expect(all).toMatchObject({ count: 1, paid: 850 });
    expect(all.transactions[0]).toMatchObject({
      id: sofa,
      amount: -900,
      matched: -850,
      exceptional: true,
    });
    expect((await search.find({ q: 'food', exceptional: true }, P)).count).toBe(
      0,
    );
  });

  it('goes along when a payment is divided, and when it is whole again', async () => {
    await mark(sofa);
    await split(
      sofa,
      { amount: -800, categoryId: 'sofas' },
      { amount: -100, categoryId: 'food' },
    );
    expect(await marks(sofa)).toEqual([false, true, true]);
    await transactions.deleteSplits(sofa, P);
    expect(await marks(sofa)).toEqual([true]);

    await split(
      sofa,
      { amount: -800, categoryId: 'sofas', exceptional: true },
      { amount: -100, categoryId: 'food', exceptional: false },
    );
    expect(await marks(sofa)).toEqual([false, false, true]);
    // Said of the whole payment, it is said of every part
    await mark(sofa);
    expect(await marks(sofa)).toEqual([false, true, true]);
    await mark(sofa, false);
    expect(await marks(sofa)).toEqual([false, false, false]);
    await split(
      sofa,
      { amount: -800, categoryId: 'sofas', exceptional: true },
      { amount: -100, categoryId: 'food' },
    );
    await transactions.deleteSplits(sofa, P);
    // Not all of it was, so the whole is not
    expect(await marks(sofa)).toEqual([false]);
  });

  it('stays when a rule divides it, and when its amount changes', async () => {
    await mark(sofa);
    const { id } = await rules.create(
      {
        name: 'Shop',
        mode: 'AUTO_APPLY',
        conditionsJson: JSON.stringify({
          operator: 'AND',
          conditions: [
            { field: 'description', operator: 'contains', value: 'shop' },
          ],
        }),
        parts: [
          { kind: 'AMOUNT', value: 100, categoryId: 'food' },
          { kind: 'REST', categoryId: 'sofas' },
        ],
      },
      P,
    );
    const divisions = new DivisionsService(prisma, new RuleEvaluatorService());
    await divisions.divide(id, [sofa], P);
    expect(await marks(sofa)).toEqual([false, true, true]);
    await transactions.update(sofa, P, { amount: -950 } as never);
    expect(await marks(sofa)).toEqual([false, true, true]);
    await divisions.undo([sofa], P);
    expect(await marks(sofa)).toEqual([true]);
  });

  it('stays when the bank brings one added by hand', async () => {
    const manual = await transactions.create(
      {
        date: '2026-12-05T00:00:00.000Z',
        amount: -80,
        description: 'Fine',
        exceptional: true,
      },
      P,
    );
    await transactions.createMany(
      [
        {
          date: '2026-12-06T00:00:00.000Z',
          amount: -80,
          description: 'CITY',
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
    expect(await marks(merged.id)).toEqual([true]);
  });

  it('comes back from a backup, and one from before knows none', async () => {
    await mark(sofa);
    const both = await paid('2026-10-20', -300, null);
    await split(
      both,
      { amount: -200, categoryId: 'sofas', exceptional: true },
      { amount: -100, categoryId: 'food' },
    );
    const backup = new BackupService(
      prisma,
      {
        get: (key: string) => (key === 'BACKUP_DIR' ? os.tmpdir() : undefined),
      } as unknown as ConfigService,
      loans,
      cash,
    );
    const file = JSON.parse(JSON.stringify(await backup.exportProfileData(P)));
    await prisma.transaction.deleteMany();
    await backup.importProfileData(file, P);
    expect(await marks(sofa)).toEqual([true]);
    expect(await marks(both)).toEqual([false, false, true]);

    for (const t of file.transactions) {
      delete t.exceptional;
      for (const s of t.splits) delete s.exceptional;
    }
    await backup.importProfileData(file, P);
    expect(await marks(sofa)).toEqual([false]);
    expect(await marks(both)).toEqual([false, false, false]);
  });
});
