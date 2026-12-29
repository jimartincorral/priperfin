import { AssetCostsService } from '../assets/asset-costs.service';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Prisma } from '../generated/client';
import { payeesMock } from '../test/payees-mock';
import { PayeesService } from '../payees/payees.service';
import { PrismaService } from '../prisma/prisma.service';
import { RecurringService } from '../recurring/recurring.service';
import { BudgetsService } from '../budgets/budgets.service';
import { InvestmentsService } from '../investments/investments.service';
import { CashService } from '../cash/cash.service';
import { LoansService } from '../loans/loans.service';
import { GoalPaymentsService } from '../savings-goals/goal-payments.service';
import { SavingsPotService } from '../savings-goals/savings-pot.service';
import { RuleEvaluatorService } from '../rules/rule-evaluator.service';
import { DivisionsService } from '../rules/divisions.service';
import { divisionsMock } from '../test/divisions-mock';
import { RulesService } from '../rules/rules.service';
import { SuggestionsService } from './suggestions.service';

const now = new Date('2026-12-27T12:00:00.000Z');

describe('SuggestionsService', () => {
  const prisma = {
    transaction: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      groupBy: jest.fn(),
      updateMany: jest.fn(),
    },
    transactionSplit: { findMany: jest.fn(), updateMany: jest.fn() },
    categorizationRule: { findMany: jest.fn(), updateMany: jest.fn() },
    category: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      deleteMany: jest.fn(),
    },
    dismissedSuggestion: {
      findMany: jest.fn(),
      upsert: jest.fn(),
      deleteMany: jest.fn(),
    },
    ruleSuggestion: { findMany: jest.fn() },
    $transaction: jest.fn(),
  };
  const budgets = {
    getFacts: jest.fn(),
    getBudget: jest.fn(),
    setBudget: jest.fn(),
  };
  const rules = { create: jest.fn(), update: jest.fn() };
  const divisions = divisionsMock();
  const investments = { findAll: jest.fn(), addPayments: jest.fn() };
  const loans = {
    findAll: jest.fn(),
    addPayments: jest.fn(),
    answer: jest.fn(),
  };
  const savingsPot = { get: jest.fn(), assign: jest.fn() };
  const payees = {} as PayeesService & { create: jest.Mock };
  const cash = { noWallet: jest.fn() };
  const goalPayments = {
    overview: jest.fn(),
    follow: jest.fn(),
    markPaid: jest.fn(),
  };
  const recurring = { paymentsOf: jest.fn() };
  const assetCosts = { overview: jest.fn(), setCosts: jest.fn() };
  let service: SuggestionsService;

  let next = 0;
  const transaction = (
    month: number,
    description: string,
    categoryId: string | null,
    over = {},
  ) => ({
    id: `t${++next}`,
    date: new Date(Date.UTC(2026, month - 1, 10)),
    amount: new Prisma.Decimal(-20),
    description,
    notes: null,
    account: null,
    counterpartyIban: null,
    merchantCategoryCode: null,
    categoryId,
    suggestedByRuleId: null,
    dividedByRuleId: null,
    createdAt: now,
    splits: [],
    ...over,
  });
  const netflix = (count: number) =>
    Array.from({ length: count }, (_, i) =>
      transaction(11 - i, 'Netflix', 'fun'),
    );
  const rule = (over = {}) => ({
    id: 'r1',
    name: 'Films',
    enabled: true,
    priority: 0,
    categoryId: 'films',
    mode: 'SUGGEST',
    conditionsJson: JSON.stringify({
      operator: 'AND',
      conditions: [
        { field: 'description', operator: 'contains', value: 'netflix' },
      ],
    }),
    createdAt: now,
    parts: [],
    lastMatched: null,
    changedAt: null,
    ...over,
  });

  beforeEach(async () => {
    jest.resetAllMocks();
    jest.useFakeTimers({ now, doNotFake: ['nextTick', 'setImmediate'] });
    for (const table of [
      prisma.transaction,
      prisma.transactionSplit,
      prisma.categorizationRule,
      prisma.category,
      prisma.dismissedSuggestion,
      prisma.ruleSuggestion,
    ]) {
      table.findMany.mockResolvedValue([]);
    }
    recurring.paymentsOf.mockResolvedValue(new Map());
    prisma.transaction.groupBy.mockResolvedValue([]);
    prisma.transaction.updateMany.mockResolvedValue({ count: 1 });
    prisma.$transaction.mockImplementation((run) => run(prisma));
    Object.assign(payees, payeesMock(), { create: jest.fn() });
    divisions.waiting.mockResolvedValue([]);
    budgets.getFacts.mockResolvedValue([]);
    investments.findAll.mockResolvedValue([]);
    loans.findAll.mockResolvedValue([]);
    savingsPot.get.mockResolvedValue({ division: null, unassigned: 0 });
    goalPayments.overview.mockResolvedValue({ active: [], suggested: [] });
    assetCosts.overview.mockResolvedValue({
      assets: [],
      categories: [],
      bills: [],
    });
    const module = await Test.createTestingModule({
      providers: [
        SuggestionsService,
        RuleEvaluatorService,
        { provide: PrismaService, useValue: prisma },
        { provide: BudgetsService, useValue: budgets },
        { provide: RulesService, useValue: rules },
        { provide: DivisionsService, useValue: divisions },
        { provide: InvestmentsService, useValue: investments },
        { provide: LoansService, useValue: loans },
        { provide: CashService, useValue: cash },
        { provide: PayeesService, useValue: payees },
        { provide: SavingsPotService, useValue: savingsPot },
        { provide: GoalPaymentsService, useValue: goalPayments },
        { provide: AssetCostsService, useValue: assetCosts },
        { provide: RecurringService, useValue: recurring },
      ],
    }).compile();
    service = module.get(SuggestionsService);
  });
  afterEach(() => jest.useRealTimers());

  describe('something exceptional', () => {
    const usual = Array.from({ length: 11 }, (_, i) =>
      transaction(11 - i, 'Market', 'food', {
        amount: new Prisma.Decimal(-600),
      }),
    );
    const sofa = (over = {}) => ({
      ...transaction(10, 'Sofas Example', 'home', {
        amount: new Prisma.Decimal(-900),
      }),
      id: 'sofa',
      ...over,
    });
    const found = async (over = {}) => {
      prisma.transaction.findMany.mockResolvedValue([...usual, sofa(over)]);
      return (await service.getAll('p1', now)).exceptional;
    };

    it('is marked only once accepted', async () => {
      const key = 'exceptional|sofa';
      expect(await found()).toMatchObject([
        {
          key,
          kind: 'exceptional',
          transaction: { id: 'sofa', amount: -900 },
          monthly: 75,
          usual: 600,
        },
      ]);
      expect(prisma.transaction.updateMany).not.toHaveBeenCalled();
      const done = await service.accept([{ key }], 'p1');
      expect(prisma.transaction.updateMany).toHaveBeenCalledWith({
        where: { id: 'sofa', profileId: 'p1' },
        data: { exceptional: true },
      });
      expect(done.exceptional).toEqual(['sofa']);

      prisma.dismissedSuggestion.findMany.mockResolvedValue([{ key }]);
      expect(await found()).toEqual([]);
    });

    it('is not a bill, a loan’s, divided or said already', async () => {
      const splits = [
        { amount: new Prisma.Decimal(-900), categoryId: 'home' },
      ].map((s) => ({ ...s, exceptional: false }));
      for (const over of [
        { exceptional: true },
        { loanId: 'l' },
        { splits },
        { cashKey: 'left:a' },
      ]) {
        expect(await found(over)).toEqual([]);
      }
      recurring.paymentsOf.mockResolvedValue(new Map([['sofa', 'bill']]));
      expect(await found()).toEqual([]);
    });
  });

  describe('what a home or car costs', () => {
    const costs = {
      categoryIds: ['fuel'],
      recurringIds: ['policy'],
      fuelIds: ['fuel'],
    };
    const with_ = (over: object = {}) =>
      assetCosts.overview.mockResolvedValue({
        assets: [
          {
            id: 'car',
            name: 'Ibiza',
            kind: 'CAR',
            chosen: false,
            soldOn: null,
            likely: costs,
            ...over,
          },
        ],
        categories: [
          { id: 'fuel', name: 'Fuel' },
          { id: 'food', name: 'Food' },
        ],
        bills: [{ id: 'policy', name: 'Policy' }],
      });

    it('is one suggestion, set only once accepted', async () => {
      with_();
      const all = await service.getAll('p1', now);
      expect(all.total).toBe(1);
      expect(all.assets).toEqual([
        {
          key: 'asset-costs|car',
          kind: 'asset-costs',
          assetId: 'car',
          asset: 'Ibiza',
          assetKind: 'CAR',
          names: ['Fuel', 'Policy'],
          costs,
        },
      ]);
      expect(assetCosts.setCosts).not.toHaveBeenCalled();
      await service.accept([{ key: 'asset-costs|car' }], 'p1');
      expect(assetCosts.setCosts).toHaveBeenCalledWith('car', costs, 'p1');
    });

    it('is not suggested once something was said, or it was sold', async () => {
      const nothing = { categoryIds: [], recurringIds: [], fuelIds: [] };
      for (const over of [
        { chosen: true },
        { soldOn: '2026-01-01' },
        { likely: nothing },
      ]) {
        with_(over);
        expect((await service.getAll('p1', now)).assets).toEqual([]);
      }
    });
  });

  describe('payments of a loan', () => {
    const payment = (id: string, day: string) => ({
      id,
      day,
      amount: -700,
      description: 'RECIBO PRESTAMO',
      accountName: 'Main',
    });
    beforeEach(() =>
      loans.findAll.mockResolvedValue([
        {
          id: 'l',
          name: 'Mortgage',
          likely: [payment('new', '2026-12-01'), payment('old', '2026-11-02')],
          questions: [],
        },
        { id: 'quiet', name: 'Car', likely: [], questions: [] },
      ]),
    );

    it('are one suggestion, asked again when another payment arrives', async () => {
      const all = await service.getAll('p1', now);
      expect(all.loans).toHaveLength(1);
      expect(all.loans[0]).toMatchObject({
        key: 'loan-payments|l|new',
        loan: 'Mortgage',
        transactions: [{ id: 'new', date: '2026-12-01' }, { id: 'old' }],
      });
      expect(all.total).toBe(1);

      prisma.dismissedSuggestion.findMany.mockResolvedValue([
        { key: 'loan-payments|l|new' },
      ]);
      expect((await service.getAll('p1', now)).loans).toEqual([]);
      loans.findAll.mockResolvedValue([
        {
          id: 'l',
          name: 'Mortgage',
          likely: [payment('newer', '2026-12-31')],
          questions: [],
        },
      ]);
      expect((await service.getAll('p1', now)).loans).toHaveLength(1);
    });

    it('go into it only once accepted, all or the ones picked', async () => {
      const key = 'loan-payments|l|new';
      await service.getAll('p1', now);
      expect(loans.addPayments).not.toHaveBeenCalled();
      await service.accept([{ key }], 'p1');
      expect(loans.addPayments).toHaveBeenLastCalledWith(
        'l',
        ['new', 'old'],
        'p1',
      );
      await service.accept([{ key, transactionIds: ['old', 'other'] }], 'p1');
      expect(loans.addPayments).toHaveBeenLastCalledWith('l', ['old'], 'p1');
    });

    it('ask what an early repayment changed, and tell the loan', async () => {
      const repayment = { id: 'x', day: '2026-12-08', amount: 5000 };
      loans.findAll.mockResolvedValue([
        { id: 'l', name: 'Mortgage', likely: [], questions: [repayment] },
      ]);
      const key = 'loan-repayment|l|x';
      const all = await service.getAll('p1', now);
      expect(all.loans).toEqual([
        {
          key,
          kind: 'loan-repayment',
          loanId: 'l',
          loan: 'Mortgage',
          repayment,
        },
      ]);
      expect(all.total).toBe(1);

      await expect(service.accept([{ key }], 'p1')).rejects.toThrow(
        'Say what the early repayment changed',
      );
      expect(loans.answer).not.toHaveBeenCalled();
      await service.accept([{ key, repayment: 'LOWER' }], 'p1');
      expect(loans.answer).toHaveBeenLastCalledWith('l', 'x', 'LOWER', 'p1');
      await service.dismiss(key, 'p1');
      expect(loans.answer).toHaveBeenLastCalledWith('l', 'x', 'NO', 'p1');
      await service.dismiss(key, 'p1', true);
      expect(loans.answer).toHaveBeenLastCalledWith('l', 'x', null, 'p1');
      expect(prisma.dismissedSuggestion.upsert).not.toHaveBeenCalled();
    });
  });

  describe('payments into an investment', () => {
    const payment = {
      id: 'x',
      day: '2026-12-08',
      amount: -500,
      description: 'Netflix',
      accountName: 'Main',
    };
    const fund = (id: string) => ({
      id,
      name: `Fund ${id}`,
      likely: [payment],
    });

    it('are one suggestion each, and not filed under a category as well', async () => {
      prisma.transaction.findMany.mockResolvedValue([
        ...netflix(3),
        transaction(12, 'Netflix', null, { id: 'x' }),
      ]);
      investments.findAll.mockResolvedValue([fund('a'), fund('b')]);
      const all = await service.getAll('p1', now);
      expect(all.investments).toEqual([
        {
          // Also what the Investments panel remembers a "no" by
          key: 'investment-payment:a:x',
          kind: 'investment-payment',
          investmentId: 'a',
          investment: 'Fund a',
          transaction: {
            id: 'x',
            date: '2026-12-08',
            amount: -500,
            description: 'Netflix',
          },
        },
      ]);
      expect(all.categorise).toEqual([]);
      expect(all.total).toBe(1);
    });

    it('move there only once accepted', async () => {
      investments.findAll.mockResolvedValue([fund('a')]);
      await service.getAll('p1', now);
      expect(investments.addPayments).not.toHaveBeenCalled();
      await service.accept([{ key: 'investment-payment:a:x' }], 'p1');
      expect(investments.addPayments).toHaveBeenCalledWith('a', ['x'], 'p1');
    });
  });

  describe('new savings', () => {
    const share = (goalId: string, amount: number) => ({
      goalId,
      name: goalId,
      targetAmount: 1000,
      savedAmount: 0,
      due: '2027-06-01',
      amount,
    });
    const division = {
      key: 'savings-division|80000',
      shares: [share('trip', 300), share('car', 0)],
      left: 0,
    };
    beforeEach(() =>
      savingsPot.get.mockResolvedValue({ division, unassigned: 300 }),
    );

    it('are divided only once accepted', async () => {
      const all = await service.getAll('p1', now);
      expect(all.savings).toEqual([
        { ...division, kind: 'savings-division', amount: 300 },
      ]);
      expect(all.total).toBe(1);
      expect(savingsPot.assign).not.toHaveBeenCalled();

      await service.accept([{ key: 'savings-division|80000' }], 'p1');
      expect(savingsPot.assign).toHaveBeenCalledWith(
        [division.shares[0]],
        'p1',
      );
    });

    it('are asked about again after a month', async () => {
      await service.dismiss('savings-division|80000', 'p1');
      const { create } = prisma.dismissedSuggestion.upsert.mock.calls[0][0];
      expect(create.until.getTime() - now.getTime()).toBe(30 * 86_400_000);
    });
  });

  describe('goals for something to be paid', () => {
    const goal = (over: object = {}) => ({
      id: 'g1',
      name: 'Insurance',
      savedAmount: new Prisma.Decimal(600),
      follows: { kind: 'bill', id: 'ins', name: 'Insurance', over: false },
      payment: null,
      ...over,
    });
    const payment = {
      id: 't9',
      day: '2026-12-20',
      amount: 620,
      description: 'ASEGURADORA',
    };
    const car = {
      kind: 'loan',
      id: 'car',
      name: 'Car',
      amount: 7000,
      due: '2028-06-01',
      worthSaving: true,
      payments: [],
    };

    it('are suggested, and added only once accepted', async () => {
      goalPayments.overview.mockResolvedValue({
        active: [goal()],
        suggested: [car, { ...car, kind: 'bill', id: 'tax', name: 'Tax' }],
      });
      const all = await service.getAll('p1', now);
      expect(all.savings).toMatchObject([
        {
          key: 'goal-new|loan|car',
          kind: 'goal-new',
          for: { kind: 'loan', id: 'car', amount: 7000, due: '2028-06-01' },
        },
        { key: 'goal-new|bill|tax' },
      ]);
      expect(all.total).toBe(2);
      expect(goalPayments.follow).not.toHaveBeenCalled();

      await service.accept(
        [{ key: 'goal-new|loan|car' }, { key: 'goal-new|bill|tax' }],
        'p1',
      );
      expect(goalPayments.follow.mock.calls).toEqual([
        [{ loanId: 'car' }, 'p1'],
        [{ recurringId: 'tax' }, 'p1'],
      ]);
    });

    it('ask whether they paid it, and never once turned down', async () => {
      const key = 'goal-paid|g1|t9';
      goalPayments.overview.mockResolvedValue({
        active: [goal({ payment: { ...payment, key } })],
        suggested: [],
      });
      const all = await service.getAll('p1', now);
      expect(all.savings).toEqual([
        {
          key,
          kind: 'goal-paid',
          for: 'bill',
          goalId: 'g1',
          goal: 'Insurance',
          savedAmount: 600,
          payment,
        },
      ]);
      await service.accept([{ key }], 'p1');
      expect(goalPayments.markPaid).toHaveBeenLastCalledWith(
        'g1',
        { paymentId: 't9' },
        'p1',
      );
      await service.accept([{ key, fromSavings: false }], 'p1');
      expect(goalPayments.markPaid).toHaveBeenLastCalledWith(
        'g1',
        { paymentId: 't9', fromSavings: false },
        'p1',
      );

      await service.dismiss(key, 'p1');
      const { create } = prisma.dismissedSuggestion.upsert.mock.calls[0][0];
      expect(create.until ?? null).toBeNull();
    });
  });

  describe('categories', () => {
    it('groups what is waiting by payee', async () => {
      const open = [
        transaction(12, 'Netflix 0012', null),
        transaction(11, 'Netflix 0011', null),
      ];
      prisma.transaction.findMany.mockResolvedValue([...netflix(3), ...open]);
      const { categorise, total } = await service.getAll('p1', now);
      expect(categorise).toMatchObject([
        {
          key: 'categorise|netflix|fun',
          payee: 'Netflix',
          categoryId: 'fun',
          because: { kind: 'payee', agree: 3, total: 3 },
          transactions: open.map(({ id }) => ({ id })),
        },
      ]);
      expect(total).toBe(1);
    });

    it('puts a rule before the habit, until it is turned down', async () => {
      prisma.transaction.findMany.mockResolvedValue([
        ...netflix(3),
        transaction(12, 'Netflix', null, { suggestedByRuleId: 'r1' }),
      ]);
      prisma.categorizationRule.findMany.mockResolvedValue([rule()]);
      expect((await service.getAll('p1', now)).categorise).toMatchObject([
        { categoryId: 'films', because: { kind: 'rule', text: 'Films' } },
      ]);
      prisma.dismissedSuggestion.findMany.mockResolvedValue([
        { key: 'categorise|netflix|films' },
      ]);
      expect((await service.getAll('p1', now)).categorise).toMatchObject([
        { categoryId: 'fun', because: { kind: 'payee' } },
      ]);
    });

    it('accepts all of a group, or only the ones picked', async () => {
      const open = [1, 2, 3].map(() => transaction(12, 'Netflix', null));
      prisma.transaction.findMany.mockResolvedValue([...netflix(3), ...open]);
      const key = 'categorise|netflix|fun';
      const picked = [open[1].id];
      const result = await service.accept(
        [{ key, transactionIds: [...picked, 'not-in-the-group'] }],
        'p1',
      );
      expect(prisma.transaction.updateMany).toHaveBeenCalledWith({
        where: { id: { in: picked }, profileId: 'p1', categoryId: null },
        data: { categoryId: 'fun' },
      });
      expect(result.categorised).toEqual([
        { categoryId: 'fun', transactionIds: picked },
      ]);
    });

    it('takes them back only where they still have that category', async () => {
      await service.undoCategories(
        [{ categoryId: 'fun', transactionIds: ['a'] }],
        'p1',
      );
      expect(prisma.transaction.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['a'] }, profileId: 'p1', categoryId: 'fun' },
        data: { categoryId: null },
      });
    });
  });

  describe('the same payee, after choosing a category for one', () => {
    const one = (over = {}) =>
      prisma.transaction.findFirst.mockResolvedValue({
        ...transaction(12, 'BAR PEPE 0012', 'fun'),
        ...over,
      });

    it('gives the others the category, whatever number the bank adds', async () => {
      one();
      const others = [
        transaction(11, 'BAR PEPE 0007', null),
        transaction(10, 'Bar Pepe', null),
        transaction(10, 'Bar Paco', null),
      ];
      prisma.transaction.findMany.mockResolvedValue(others);
      const ids = [others[0].id, others[1].id];
      expect(await service.similar('t', 'p1')).toMatchObject({
        transactionIds: ids,
      });
      expect(await service.applyToSimilar('t', 'p1')).toEqual({
        categoryId: 'fun',
        transactionIds: ids,
      });
      expect(prisma.transaction.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ids }, profileId: 'p1', categoryId: null },
        data: { categoryId: 'fun' },
      });
    });

    it('does nothing without a category, or for another profile', async () => {
      one({ categoryId: null });
      await expect(service.applyToSimilar('t', 'p1')).rejects.toThrow(
        BadRequestException,
      );
      prisma.transaction.findFirst.mockResolvedValue(null);
      await expect(service.applyToSimilar('t', 'p2')).rejects.toThrow(
        NotFoundException,
      );
      expect(prisma.transaction.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('names for shops', () => {
    const films = {
      id: 'n1',
      name: 'Streaming',
      words: ['netflix'],
      ibans: [],
      category: { id: 'films', type: 'EXPENSE' },
    };
    const named = (over: object = {}) =>
      Object.assign(payees, payeesMock([films], true), {
        create: jest.fn(),
        ...over,
      });

    it('bring their category, after a rule and before the habit', async () => {
      named();
      prisma.transaction.findMany.mockResolvedValue([
        ...netflix(3),
        transaction(12, 'Netflix 0012', null),
      ]);
      expect((await service.getAll('p1', now)).categorise).toMatchObject([
        {
          payee: 'Streaming',
          categoryId: 'films',
          because: { kind: 'named', text: 'Streaming' },
        },
      ]);
      expect(
        await service.forDescription({ description: 'netflix 3' }, 'p1', now),
      ).toMatchObject({ categoryId: 'films', because: { kind: 'named' } });

      prisma.categorizationRule.findMany.mockResolvedValue([
        rule({ categoryId: 'fun' }),
      ]);
      prisma.transaction.findMany.mockResolvedValue([
        transaction(12, 'Netflix', null, { suggestedByRuleId: 'r1' }),
      ]);
      expect((await service.getAll('p1', now)).categorise).toMatchObject([
        { categoryId: 'fun', because: { kind: 'rule' } },
      ]);
    });

    it('need no rule that would do the same', async () => {
      named();
      prisma.transaction.findMany.mockResolvedValue(
        netflix(6).map((t) => ({ ...t, categoryId: 'films' })),
      );
      expect((await service.getAll('p1', now)).rules).toEqual([]);
      // Filed elsewhere all the same: that can be worth a rule
      prisma.transaction.findMany.mockResolvedValue(netflix(6));
      expect((await service.getAll('p1', now)).rules).toHaveLength(1);
    });

    it('are given only once accepted, as suggested or changed', async () => {
      const key = 'payee-new|super sol';
      const suggestions = jest.fn((_: string, no: (key: string) => boolean) =>
        Promise.resolve(
          no(key)
            ? []
            : [
                {
                  key,
                  kind: 'payee-new',
                  name: 'Super Sol',
                  words: ['super sol'],
                  ibans: [],
                  payments: 9,
                  shown: ['Super Sol', 'Super Sol Toledo'],
                },
              ],
        ),
      );
      named({ suggestions });
      expect(await service.getAll('p1', now)).toMatchObject({
        names: [{ key }],
        total: 1,
      });
      expect(payees.create).not.toHaveBeenCalled();
      await service.accept([{ key, name: ' My shop ' }], 'p1');
      expect(payees.create).toHaveBeenCalledWith(
        { name: 'My shop', words: ['super sol'], ibans: [] },
        'p1',
      );
      prisma.dismissedSuggestion.findMany.mockResolvedValue([{ key }]);
      expect((await service.getAll('p1', now)).names).toEqual([]);
    });

    it('count as the same place when a category was just chosen', async () => {
      named();
      prisma.transaction.findFirst.mockResolvedValue(
        transaction(12, 'NETFLIX MADRID', 'fun'),
      );
      const others = [
        transaction(11, 'NETFLIX TOLEDO', null),
        transaction(11, 'BAR TOLEDO', null),
      ];
      prisma.transaction.findMany.mockResolvedValue(others);
      expect(await service.similar('t', 'p1')).toMatchObject({
        payee: 'Streaming',
        transactionIds: [others[0].id],
      });
    });
  });

  describe('rules', () => {
    const key = 'rule-new|description:contains:"netflix"|fun';

    it('creates the one that is accepted, as automatic', async () => {
      prisma.transaction.findMany.mockResolvedValue(netflix(6));
      prisma.category.findFirst.mockResolvedValue({ name: 'Fun' });
      await service.accept([{ key }], 'p1');
      expect(rules.create).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'netflix → Fun',
          categoryId: 'fun',
          mode: 'AUTO_APPLY',
        }),
        'p1',
      );
    });

    it('still respects those turned down before v1.36', async () => {
      prisma.transaction.findMany.mockResolvedValue(netflix(6));
      expect((await service.getAll('p1', now)).rules).toMatchObject([{ key }]);
      prisma.ruleSuggestion.findMany.mockResolvedValue([
        { conditionsJson: rule().conditionsJson, categoryId: 'fun' },
      ]);
      expect((await service.getAll('p1', now)).rules).toEqual([]);
    });

    it('stops following a rule the user keeps correcting', async () => {
      const moved = netflix(4).map((t) => ({ ...t, suggestedByRuleId: 'r1' }));
      prisma.transaction.findMany.mockResolvedValue([
        ...moved,
        transaction(12, 'Netflix', null, { suggestedByRuleId: 'r1' }),
      ]);
      prisma.categorizationRule.findMany.mockResolvedValue([rule()]);
      const all = await service.getAll('p1', now);
      expect(all.rules).toMatchObject([
        { kind: 'rule-category', rule: { name: 'Films' }, categoryId: 'fun' },
      ]);
      expect(all.categorise).toMatchObject([{ categoryId: 'fun' }]);
    });
  });

  it('changes a budget from this month or the next, keeping its rollover', async () => {
    budgets.getFacts.mockResolvedValue([
      {
        categoryId: 'food',
        parentId: null,
        timeline: [
          {
            amount: 100,
            period: 'MONTHLY',
            rolloverFrom: '2026-01',
            until: null,
          },
        ],
        spentIn: () => 150,
      },
    ]);
    budgets.getBudget.mockResolvedValue({ budgetRollover: true });
    prisma.transaction.findMany.mockResolvedValue([
      transaction(1, 'First', null, { date: new Date('2026-01-01') }),
    ]);
    const key = 'budget-raise|food';
    await service.accept([{ key, from: 'next' }], 'p1');
    expect(budgets.setBudget).toHaveBeenCalledWith(
      'food',
      { amount: 150, period: 'MONTHLY', rollover: true, month: '2027-01' },
      'p1',
    );
  });

  describe('dividing payments', () => {
    const divided = (id: string, amount: number, over = {}) => ({
      id,
      date: '2026-12-05',
      amount,
      description: 'Telco',
      splits: [
        { amount: -30, categoryId: 'mobile', costObjectId: null },
        { amount: amount + 30, categoryId: 'internet', costObjectId: null },
      ],
      usual: true,
      ...over,
    });
    const newest = new Date('2026-12-06T10:00:00.000Z');
    const many = 'divide-all|r9|2026-12-06T10:00:00.000Z';

    it('asks once for those of the usual size, and one by one for the rest', async () => {
      divisions.waiting.mockResolvedValue([
        {
          rule: { id: 'r9', name: 'Telco' },
          typical: -65,
          newest,
          transactions: [
            divided('a', -65),
            divided('b', -66),
            divided('c', -140, { usual: false }),
            divided('d', -20, { splits: null }),
          ],
        },
      ] as never);
      const { divide, total } = await service.getAll('p1', now);
      expect(
        divide.map((s) => [
          s.key,
          s.unusual,
          s.transactions.map((t) => t.id).join(),
        ]),
      ).toEqual([
        [many, false, 'a,b'],
        ['divide|c', true, 'c'],
        ['divide|d', true, 'd'],
      ]);
      expect(divide[0].transactions[0]).not.toHaveProperty('usual');
      expect(total).toBe(3);

      divisions.divide.mockResolvedValue({ transactionIds: ['b'] });
      const done = await service.accept(
        [{ key: many, transactionIds: ['b', 'c'] }],
        'p1',
      );
      expect(divisions.divide).toHaveBeenCalledWith('r9', ['b'], 'p1');
      expect(done).toMatchObject({ divided: ['b'], rules: [] });
    });

    const bills = (mobile: number, over = {}, from = 8) =>
      Array.from({ length: 4 }, (_, i) =>
        transaction(from + i, 'RECIBO TELCO CASA', null, {
          amount: new Prisma.Decimal(-65 - i),
          splits: [
            { amount: mobile, categoryId: 'mobile' },
            { amount: -65 - i - mobile, categoryId: 'internet' },
          ].map((s) => ({
            ...s,
            amount: new Prisma.Decimal(s.amount),
            costObjectId: null,
            description: null,
          })),
          ...over,
        }),
      );
    const parts = (value: number) => [
      expect.objectContaining({ kind: 'AMOUNT', value, categoryId: 'mobile' }),
      expect.objectContaining({ kind: 'REST', categoryId: 'internet' }),
    ];

    it('offers a rule for what is always divided alike', async () => {
      prisma.transaction.findMany.mockResolvedValue(bills(-30));
      const [s] = (await service.getAll('p1', now)).rules;
      expect(s).toMatchObject({
        kind: 'rule-divide',
        rule: null,
        agree: 4,
        total: 4,
        parts: parts(30),
      });
      rules.create.mockResolvedValue({ id: 'new' });
      const done = await service.accept([{ key: s.key }], 'p1');
      expect(rules.create).toHaveBeenCalledWith(
        expect.objectContaining({ mode: 'AUTO_APPLY', parts: parts(30) }),
        'p1',
      );
      // Which earlier payments, if any, is the next question
      expect(done).toMatchObject({ rules: ['new'], divided: [] });
      expect(divisions.divide).not.toHaveBeenCalled();

      prisma.dismissedSuggestion.findMany.mockResolvedValue([{ key: s.key }]);
      expect((await service.getAll('p1', now)).rules).toEqual([]);
    });

    it('does not offer one category for what is divided', async () => {
      // Whole in the months before, all in one category
      const before = Array.from({ length: 6 }, (_, i) =>
        transaction(1 + i, 'RECIBO TELCO CASA', 'internet'),
      );
      prisma.transaction.findMany.mockResolvedValue([...bills(-30), ...before]);
      const kinds = async () =>
        (await service.getAll('p1', now)).rules.map((s) => s.kind);
      const { rules: offered } = await service.getAll('p1', now);
      expect(offered.map((s) => s.kind)).toEqual(['rule-divide']);
      // They do not want it divided: then the category is worth a rule
      prisma.dismissedSuggestion.findMany.mockResolvedValue([
        { key: offered[0].key },
      ]);
      expect(await kinds()).toEqual(['rule-new']);
      prisma.dismissedSuggestion.findMany.mockResolvedValue([]);
      prisma.categorizationRule.findMany.mockResolvedValue([
        rule({
          id: 'r9',
          name: 'Telco',
          categoryId: null,
          conditionsJson: JSON.parse(JSON.stringify(offered[0])).conditionsJson,
          parts: bills(-30)[0].splits.map((s, i) => ({
            ...s,
            kind: i ? 'REST' : 'AMOUNT',
            value: i ? null : new Prisma.Decimal(30),
          })),
        }),
      ]);
      expect(await kinds()).toEqual([]);
    });

    it('offers to change a rule they keep correcting', async () => {
      prisma.transaction.findMany.mockResolvedValue(bills(-34));
      prisma.categorizationRule.findMany.mockResolvedValue([
        rule({
          id: 'r9',
          name: 'Telco',
          categoryId: null,
          mode: 'AUTO_APPLY',
          createdAt: new Date('2026-06-01'),
          conditionsJson: JSON.stringify({
            operator: 'AND',
            conditions: [
              { field: 'description', operator: 'contains', value: 'telco' },
            ],
          }),
          parts: [
            {
              kind: 'AMOUNT',
              value: new Prisma.Decimal(30),
              categoryId: 'mobile',
              costObjectId: null,
              description: null,
            },
            {
              kind: 'REST',
              value: null,
              categoryId: 'internet',
              costObjectId: null,
              description: null,
            },
          ],
        }),
      ]);
      const [s, ...more] = (await service.getAll('p1', now)).rules;
      expect(more).toEqual([]);
      expect(s).toMatchObject({
        kind: 'rule-parts',
        rule: { name: 'Telco' },
        parts: parts(34),
      });
      await service.accept([{ key: s.key }], 'p1');
      expect(rules.update).toHaveBeenCalledWith('r9', 'p1', {
        parts: parts(34),
      });
    });
  });

  it('refuses a suggestion that no longer applies', async () => {
    await expect(
      service.accept([{ key: 'budget-raise|gone' }], 'p1'),
    ).rejects.toThrow(NotFoundException);
  });

  it('leaves alone a category that a wallet uses, however rarely', async () => {
    const category = (id: string, count = {}) => ({
      id,
      name: id,
      type: 'EXPENSE',
      parentId: 'out',
      budget: null,
      _count: { children: 0, savingsGoals: 0, cashWallets: 0, ...count },
    });
    prisma.category.findMany.mockResolvedValue([
      { ...category('out', { children: 2 }), parentId: null },
      category('zoo'),
      category('cash', { cashWallets: 1 }),
    ]);
    // Once each, long ago
    prisma.transaction.groupBy.mockImplementation(({ _min }) =>
      Promise.resolve(
        _min
          ? ['zoo', 'cash'].map((categoryId) => ({
              categoryId,
              _count: { _all: 1 },
              _min: { date: new Date('2025-01-10') },
            }))
          : [],
      ),
    );
    const { categories } = await service.getAll('p1', now);
    expect(categories).toMatchObject([
      { kind: 'category-merge', fromId: 'zoo', intoId: 'out' },
    ]);
  });

  it('turns budgets down for half a year, everything else for good', async () => {
    await service.dismiss('budget-raise|food', 'p1');
    await service.dismiss('categorise|netflix|fun', 'p1');
    const until = prisma.dismissedSuggestion.upsert.mock.calls.map(
      ([{ create }]) => create.until,
    );
    expect(until).toEqual([new Date('2027-06-01T00:00:00.000Z'), null]);
    await service.dismiss('categorise|netflix|fun', 'p1', true);
    expect(prisma.dismissedSuggestion.deleteMany).toHaveBeenCalledWith({
      where: { profileId: 'p1', key: 'categorise|netflix|fun' },
    });
  });

  it('knows the category of a transaction being typed in', async () => {
    prisma.transaction.findMany.mockResolvedValue(netflix(3));
    const ask = (description: string) =>
      service.forDescription({ description }, 'p1', now);
    expect(await ask('netflix')).toMatchObject({ categoryId: 'fun' });
    expect(await ask('Bazar')).toEqual({ categoryId: null, because: null });
    prisma.categorizationRule.findMany.mockResolvedValue([rule()]);
    expect(await ask('netflix')).toMatchObject({ categoryId: 'films' });
  });
});
