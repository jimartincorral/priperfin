import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { lastValueFrom, of } from 'rxjs';
import type { CashService } from '../cash/cash.service';
import type { LoansService } from '../loans/loans.service';
import { PrismaService } from '../prisma/prisma.service';
import { ReportsService } from '../reports/reports.service';
import type { RulesService } from '../rules/rules.service';
import { divisionsMock } from '../test/divisions-mock';
import { testDatabase } from '../test/test-database';
import { TransactionsService } from '../transactions/transactions.service';
import { PayeeFiguresService } from './payee-figures.service';
import { PayeeTitlesInterceptor } from './payee-titles.interceptor';
import { PayeesService } from './payees.service';

const P = 'profile';
const TODAY = '2026-12-28';

describe('PayeesService', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let payees: PayeesService;
  let figures: PayeeFiguresService;
  let transactions: TransactionsService;
  const rule = jest.fn();

  beforeAll(async () => {
    ({ prisma, close } = await testDatabase('payees'));
    payees = new PayeesService(prisma);
    figures = new PayeeFiguresService(payees, new ReportsService(prisma));
    transactions = new TransactionsService(
      prisma,
      { evaluateTransaction: rule } as unknown as RulesService,
      {
        settle: jest.fn(),
        followPayments: jest.fn(),
      } as unknown as LoansService,
      { settle: jest.fn(), follow: jest.fn() } as unknown as CashService,
      payees,
      divisionsMock(),
    );
  }, 60_000);
  afterAll(() => close?.());

  let n = 0;
  const pay = (
    description: string,
    amount: number,
    day = '2026-12-01',
    over: Record<string, unknown> = {},
  ) =>
    prisma.transaction.create({
      data: {
        id: `t${++n}`,
        externalId: `x${n}`,
        date: new Date(`${day}T00:00:00.000Z`),
        amount,
        description,
        profileId: P,
        ...over,
      },
    });
  const categoryOf = async (id: string) =>
    (await prisma.transaction.findUniqueOrThrow({ where: { id } })).categoryId;

  beforeEach(async () => {
    rule.mockReset().mockResolvedValue(null);
    await prisma.profile.deleteMany();
    await prisma.setting.deleteMany();
    await prisma.profile.createMany({
      data: [P, 'other'].map((id) => ({ id, name: id, pinHash: '-' })),
    });
    await prisma.category.createMany({
      data: [
        ['food', 'EXPENSE'],
        ['fuel', 'EXPENSE'],
        ['pay', 'INCOME'],
      ].map(([id, type]) => ({
        id,
        name: id,
        icon: '',
        type: type as 'EXPENSE',
        profileId: P,
      })),
    });
  });

  it('names every payment, in all years, without touching any', async () => {
    const old = await pay('COMPRA 4821 SUPER SOL 0231', -20, '2023-02-01');
    await pay('SUPER SOL GETAFE', -30);
    await pay('SUPERMERCADO', -40);
    const { payee, categorised } = await payees.create(
      { name: 'Súper Sol', words: ['Super Sol', 'súper sol'] },
      P,
    );
    expect(payee).toMatchObject({ name: 'Súper Sol', words: ['super sol'] });
    expect(categorised).toBeNull();

    const { payees: list, unnamed } = await payees.findAll(P);
    expect(list).toEqual([
      expect.objectContaining({
        id: payee.id,
        payments: 2,
        last: '2026-12-01',
      }),
    ]);
    expect(unnamed).toEqual([
      {
        key: 'supermercado',
        name: 'Supermercado',
        payments: 1,
        last: '2026-12-01',
      },
    ]);

    const rows = await transactions.findAll({}, P);
    expect(rows.map((r) => [r.title, r.payeeId, r.description])).toEqual(
      expect.arrayContaining([
        ['Súper Sol', payee.id, 'COMPRA 4821 SUPER SOL 0231'],
        ['Supermercado', undefined, 'SUPERMERCADO'],
      ]),
    );
    expect(await payees.titles([old.id, 'none'], P)).toEqual(
      new Map([[old.id, 'Súper Sol']]),
    );

    await payees.remove(payee.id, P);
    expect((await transactions.findOne(old.id, P)).title).toBe(
      'Compra Super Sol',
    );
    await expect(payees.remove(payee.id, P)).rejects.toThrow('no longer');
  });

  it('shows the bank text when tidying is off', async () => {
    await pay('COMPRA 4821 SUPER SOL 0231', -20);
    await prisma.setting.create({
      data: { key: `profile_${P}:tidy_names`, value: 'off' },
    });
    expect((await payees.findAll(P)).unnamed[0].name).toBe(
      'COMPRA 4821 SUPER SOL 0231',
    );
    expect((await payees.findAll(P)).tidy).toBe(false);
  });

  it('adds to a name that is there, and refuses words another one has', async () => {
    const first = await payees.create(
      { name: 'Super Sol', words: ['super sol'], categoryId: 'food' },
      P,
    );
    const again = await payees.create(
      { name: 'super sol', words: ['sol express'], ibans: ['es11 2222'] },
      P,
    );
    expect(again.payee).toEqual({
      id: first.payee.id,
      name: 'Super Sol',
      words: ['super sol', 'sol express'],
      ibans: ['ES112222'],
      categoryId: 'food',
    });

    await expect(
      payees.create({ name: 'Other', words: ['SUPER SOL'] }, P),
    ).rejects.toThrow('Another name already goes by these words');
    await expect(
      payees.create({ name: 'Other', words: ['0231'] }, P),
    ).rejects.toThrow('Say by which words');
    const other = await payees.create({ name: 'Other', words: ['bar'] }, P);
    await expect(
      payees.update(other.payee.id, { name: 'SUPER SOL', words: ['bar'] }, P),
    ).rejects.toThrow('There is another one with this name');
    // Its own words are no conflict
    await expect(
      payees.update(
        other.payee.id,
        { name: 'Bar', words: ['bar', 'pub'], categoryId: null },
        P,
      ),
    ).resolves.toMatchObject({ payee: { name: 'Bar', words: ['bar', 'pub'] } });
  });

  it('keeps to the profile', async () => {
    const mine = await payees.create({ name: 'Bar', words: ['bar'] }, P);
    await pay('BAR', -1, '2026-12-01', { profileId: 'other' });
    expect((await payees.findAll('other')).unnamed[0].name).toBe('Bar');
    expect((await payees.findAll('other')).payees).toEqual([]);
    await expect(
      payees.update(mine.payee.id, { name: 'Bar', words: ['bar'] }, 'other'),
    ).rejects.toThrow('no longer');
    await expect(payees.remove(mine.payee.id, 'other')).rejects.toThrow();
    await expect(
      payees.create(
        { name: 'Pub', words: ['pub'], categoryId: 'food' },
        'other',
      ),
    ).rejects.toThrow('Category not found');
  });

  describe('a category with the name', () => {
    it('goes to its payments without one only when asked', async () => {
      const open = await pay('SUPER SOL 1', -10);
      const refund = await pay('SUPER SOL 2', 5);
      const chosen = await pay('SUPER SOL 3', -10, undefined, {
        categoryId: 'fuel',
      });
      const own = await pay('SUPER SOL 4', -10, undefined, {
        isTransfer: true,
      });
      const { payee } = await payees.create(
        { name: 'Sol', words: ['super sol'], categoryId: 'food' },
        P,
      );
      expect(await categoryOf(open.id)).toBeNull();
      expect(
        await payees.preview({ words: ['Super Sol'], id: payee.id }, P),
      ).toMatchObject({ payments: 4, withoutCategory: 2, taken: null });

      const { categorised } = await payees.update(
        payee.id,
        { ...payee, categorise: true },
        P,
      );
      expect(categorised!.categoryId).toBe('food');
      expect(categorised!.transactionIds.sort()).toEqual(
        [open.id, refund.id].sort(),
      );
      expect(await categoryOf(open.id)).toBe('food');
      expect(await categoryOf(chosen.id)).toBe('fuel');
      expect(await categoryOf(own.id)).toBeNull();
    });

    it('goes to new payments, unless a rule says something', async () => {
      await payees.create(
        { name: 'Sol', words: ['super sol'], categoryId: 'food' },
        P,
      );
      await payees.create(
        { name: 'Work', ibans: ['ES1'], categoryId: 'pay' },
        P,
      );
      const dto = (description: string, amount: number, over: object = {}) => ({
        date: '2026-12-02T00:00:00.000Z',
        description,
        amount,
        ...over,
      });
      await transactions.createMany(
        [
          dto('SUPER SOL 9', -3),
          dto('NOMINA', 1500, { counterpartyIban: 'ES1' }),
          dto('CUOTA', -15, { counterpartyIban: 'ES1' }),
          dto('SUPER SOL 10', -4, { categoryId: 'fuel' }),
        ] as never,
        false,
        [],
        P,
      );
      rule.mockResolvedValue({
        mode: 'SUGGEST',
        rule: await prisma.categorizationRule.create({
          data: {
            name: 'r',
            conditionsJson: '{}',
            profileId: P,
            categoryId: 'fuel',
            mode: 'SUGGEST',
          },
        }),
      });
      await transactions.create(dto('SUPER SOL 11', -5) as never, P);
      rule.mockResolvedValue(null);
      await transactions.create(dto('SUPER SOL 12', -6) as never, P);

      const rows = await prisma.transaction.findMany({
        where: { profileId: P },
      });
      expect(
        Object.fromEntries(rows.map((r) => [r.description, r.categoryId])),
      ).toEqual({
        'SUPER SOL 9': 'food',
        NOMINA: 'pay',
        CUOTA: null,
        'SUPER SOL 10': 'fuel',
        'SUPER SOL 11': null,
        'SUPER SOL 12': 'food',
      });
    });
  });

  describe('what naming one starts from', () => {
    it('is its tidy name, its words and its account', async () => {
      await pay('ABONO DE ANA RUIZ 991', 10, undefined, {
        counterpartyIban: 'ES1',
      });
      const last = await pay('ANA RUIZ REGALO', 10, undefined, {
        counterpartyIban: 'ES1',
      });
      expect(await payees.propose(last.id, P)).toEqual({
        payee: null,
        name: 'Ana Ruiz Regalo',
        words: ['ana ruiz regalo'],
        ibans: ['ES1'],
        description: 'ANA RUIZ REGALO',
      });
    });

    it('leaves out the account of a payment service', async () => {
      for (const shop of ['TIENDA VERDE', 'OPTICA CLARA', 'OPTICA CLARA']) {
        await pay(shop, -10, undefined, { counterpartyIban: 'ES9' });
      }
      const [row] = await prisma.transaction.findMany({
        where: { description: 'TIENDA VERDE' },
      });
      expect((await payees.propose(row.id, P)).ibans).toEqual([]);
    });

    it('starts from what is suggested, unless that was turned down', async () => {
      for (const text of [
        'SUPER SOL MADRID',
        'SUPER SOL MADRID',
        'SUPER SOL TOLEDO',
        'BAR LUNA MADRID',
        'OPTICA CLARA TOLEDO',
      ]) {
        await pay(text, -10);
      }
      const [row] = await prisma.transaction.findMany({
        where: { description: 'SUPER SOL TOLEDO' },
      });
      expect(await payees.propose(row.id, P)).toMatchObject({
        name: 'Super Sol',
        words: ['super sol'],
      });
      await prisma.dismissedSuggestion.create({
        data: { key: 'payee-new|super sol', profileId: P },
      });
      expect(await payees.propose(row.id, P)).toMatchObject({
        name: 'Super Sol Toledo',
        words: ['super sol toledo'],
      });
    });

    it('is the name it has, and nothing for own transfers', async () => {
      const row = await pay('SUPER SOL', -10);
      const { payee } = await payees.create(
        { name: 'Sol', words: ['super sol'] },
        P,
      );
      expect(await payees.propose(row.id, P)).toMatchObject({
        payee,
        name: 'Sol',
      });
      const own = await pay('TRASPASO', -10, undefined, {
        transferId: 'x',
        isTransfer: true,
      });
      await expect(payees.propose(own.id, P)).rejects.toThrow('own accounts');
    });
  });

  describe('figures', () => {
    beforeEach(async () => {
      await prisma.loan.create({
        data: {
          id: 'loan',
          name: 'Car',
          amount: 1000,
          firstPayment: '2026-01-01',
          months: 12,
          rate: 5,
          profileId: P,
        } as never,
      });
      await pay('SUPER SOL 1', -60, '2026-12-03', { categoryId: 'food' });
      await pay('SUPER SOL GETAFE', -40, '2026-11-03', { categoryId: 'food' });
      await pay('SUPER SOL 2', 10, '2026-12-05', { categoryId: 'food' });
      await pay('BANCO', -100, '2026-12-05', {
        categoryId: 'fuel',
        loanId: 'loan',
        debtPart: -80,
      });
      await pay('EMPRESA', 1500, '2026-12-01');
      await pay('TRASPASO', -500, '2026-12-01', {
        isTransfer: true,
        transferId: 'x',
      });
      await prisma.transaction.create({
        data: {
          id: 'left',
          date: new Date('2026-12-06'),
          amount: -25,
          description: 'Cash',
          cashKey: 'left:1',
          profileId: P,
        },
      });
    });
    const month = { filterMode: 'month', month: 12, year: 2026 } as never;

    it('say where the most was spent, as the reports count it', async () => {
      const { payee } = await payees.create(
        { name: 'Sol', words: ['super sol'] },
        P,
      );
      expect(await figures.spending(month, P)).toEqual({
        // 50 + 20 of interest + 25 of cash nobody explained
        total: 95,
        count: 2,
        items: [
          {
            id: payee.id,
            key: 'super sol',
            name: 'Sol',
            amount: 50,
            payments: 1,
          },
          { id: null, key: 'banco', name: 'Banco', amount: 20, payments: 1 },
        ],
      });
      const reported = await new ReportsService(prisma).getCategoryBreakdown(
        month,
        P,
      );
      expect(reported.reduce((sum, c) => sum + c.spent, 0)).toBe(95);
    });

    it('show one of them in every year, named or not', async () => {
      await pay('SUPER SOL 3', -50, '2024-06-01', { categoryId: 'food' });
      const { payee } = await payees.create(
        { name: 'Sol', words: ['super sol'] },
        P,
      );
      const sol = await figures.details({ id: payee.id }, P, TODAY);
      expect(sol).toMatchObject({
        payee,
        name: 'Sol',
        count: 4,
        way: 'out',
        paid: 150,
        received: 10,
        notSpending: 0,
        first: '2024-06-01',
        last: '2026-12-05',
        usual: { amount: 50, steady: false, count: 2, months: 12 },
        categories: [{ categoryId: 'food', amount: 140 }],
      });
      expect(sol.years.map((y) => [y.year, y.paid, y.count])).toEqual([
        [2026, 100, 3],
        [2025, 0, 0],
        [2024, 50, 1],
      ]);
      expect(sol.months).toHaveLength(24);
      expect(sol.months.slice(-2)).toEqual([
        { month: '2026-11', amount: 40 },
        { month: '2026-12', amount: 50 },
      ]);
      expect(sol.payments[0]).toMatchObject({ day: '2026-12-05', amount: 10 });

      const bank = await figures.details({ key: 'banco' }, P, TODAY);
      expect(bank).toMatchObject({
        payee: null,
        name: 'Banco',
        paid: 100,
        notSpending: 80,
      });
      const work = await figures.details({ key: 'empresa' }, P, TODAY);
      expect(work).toMatchObject({ way: 'in', received: 1500, paid: 0 });
    });

    it('are empty for one that is not there', async () => {
      expect(await figures.details({ key: 'none' }, P, TODAY)).toMatchObject({
        payee: null,
        count: 0,
        years: [],
        usual: null,
        payments: [],
      });
    });
  });

  it('puts the name on each payment of an answer', async () => {
    const row = await pay('SUPER SOL 0231 GETAFE', -10);
    const answer = {
      loans: [
        { id: 'loan', description: 'Mine' },
        {
          payments: [
            { id: row.id, description: row.description, on: row.date },
          ],
        },
      ],
    };
    const titled = await lastValueFrom(
      new PayeeTitlesInterceptor(payees).intercept(
        {
          switchToHttp: () => ({ getRequest: () => ({ profile: { id: P } }) }),
        } as unknown as ExecutionContext,
        { handle: () => of(answer) } as CallHandler,
      ),
    );
    expect(titled).toEqual({
      loans: [
        { id: 'loan', description: 'Mine' },
        {
          payments: [
            {
              id: row.id,
              description: 'SUPER SOL 0231 GETAFE',
              title: 'Super Sol Getafe',
              on: row.date,
            },
          ],
        },
      ],
    });
  });
});
