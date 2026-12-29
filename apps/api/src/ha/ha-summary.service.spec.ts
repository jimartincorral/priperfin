import { Test } from '@nestjs/testing';
import { Decimal } from '@prisma/client-runtime-utils';
import { HaSummaryService } from './ha-summary.service';
import { PrismaService } from '../prisma/prisma.service';
import { ReportsService } from '../reports/reports.service';
import { SavingsGoalsService } from '../savings-goals/savings-goals.service';
import { BankSyncService } from '../bank-sync/bank-sync.service';
import { BudgetsService } from '../budgets/budgets.service';
import { SuggestionsService } from '../suggestions/suggestions.service';
import { RecurringService } from '../recurring/recurring.service';
import { NetWorthService } from '../trends/net-worth.service';
import { NetWorthPart, totalsAt } from '../trends/net-worth';

describe('HaSummaryService', () => {
  const profile = { id: 'profile-1', name: 'Jose' };
  const now = new Date('2026-10-09T12:00:00.000Z');

  const prisma = {
    setting: { findUnique: jest.fn() },
    transaction: { count: jest.fn() },
  };
  const netWorth = { today: jest.fn() };
  const reports = { getCashFlowTotals: jest.fn() };
  const budgets = { getReport: jest.fn() };
  const suggestions = { countRules: jest.fn() };
  const goals = { findAll: jest.fn() };
  const bankSync = { getConnections: jest.fn() };
  const recurring = { getSummary: jest.fn() };

  let service: HaSummaryService;

  beforeEach(async () => {
    jest.clearAllMocks();
    prisma.setting.findUnique.mockImplementation(({ where }) =>
      Promise.resolve(
        where.key === 'currency' ? { key: 'currency', value: 'EUR' } : null,
      ),
    );
    prisma.transaction.count.mockResolvedValue(3);
    suggestions.countRules.mockResolvedValue(2);
    reports.getCashFlowTotals.mockResolvedValue({
      income: 3000,
      expenses: 1200.5,
      net: 1799.5,
    });
    budgets.getReport.mockResolvedValue({
      items: [],
      totals: { available: 0, spent: 0, remaining: 0, overCount: 0 },
    });
    netWorth.today.mockResolvedValue({ parts: [], totals: totalsAt([], 0) });
    goals.findAll.mockResolvedValue([]);
    bankSync.getConnections.mockResolvedValue([]);

    const module = await Test.createTestingModule({
      providers: [
        HaSummaryService,
        { provide: PrismaService, useValue: prisma },
        { provide: NetWorthService, useValue: netWorth },
        { provide: ReportsService, useValue: reports },
        { provide: SavingsGoalsService, useValue: goals },
        { provide: BankSyncService, useValue: bankSync },
        { provide: BudgetsService, useValue: budgets },
        { provide: SuggestionsService, useValue: suggestions },
        { provide: RecurringService, useValue: recurring },
      ],
    }).compile();
    service = module.get(HaSummaryService);
  });

  it('reports counts, month totals and currency for the current UTC month', async () => {
    const summary = await service.getSummary(profile, now);

    expect(summary.profile).toEqual(profile);
    expect(summary.currency).toBe('EUR');
    expect(summary.uncategorizedCount).toBe(3);
    expect(summary.pendingSuggestions).toBe(2);
    expect(summary.month).toEqual({
      year: 2026,
      month: 10,
      income: 3000,
      expenses: 1200.5,
      net: 1799.5,
    });
    expect(reports.getCashFlowTotals).toHaveBeenCalledWith('profile-1', {
      gte: new Date('2026-10-01T00:00:00.000Z'),
      lt: new Date('2026-11-01T00:00:00.000Z'),
    });
    expect(prisma.transaction.count).toHaveBeenCalledWith({
      where: {
        profileId: 'profile-1',
        isTransfer: false,
        cashKey: null,
        // Divided: its parts have the categories
        OR: [
          { categoryId: null, splits: { none: {} } },
          { splits: { some: { categoryId: null } } },
        ],
      },
    });
    expect(summary.bank).toEqual({
      connectionCount: 0,
      lastSyncAt: null,
      expired: false,
      daysUntilExpiry: null,
    });
    expect(summary.lastImport).toBeNull();
  });

  it('passes on the bills of the profile', async () => {
    const bills = { dueThisMonth: 42, alerts: [] };
    recurring.getSummary.mockResolvedValue(bills);
    expect((await service.getSummary(profile, now)).bills).toBe(bills);
    expect(recurring.getSummary).toHaveBeenCalledWith('profile-1', now);
  });

  it('takes what is owed off, and counts what is no money in net worth only', async () => {
    const parts = [
      { kind: 'account', id: 'a1', name: 'Checking', values: [1500.46] },
      // What is owed, as money: 200 to pay
      { kind: 'card', id: 'a2', name: 'Card', values: [-200] },
      { kind: 'other', id: null, name: '', values: [50] },
      { kind: 'investment', id: 'i1', name: 'Fund', values: [1000] },
      { kind: 'asset', id: 'h', name: 'Home', values: [200000] },
      { kind: 'loan', id: 'l', name: 'Mortgage', values: [-120000] },
    ] as NetWorthPart[];
    netWorth.today.mockResolvedValue({ parts, totals: totalsAt(parts, 0) });

    const summary = await service.getSummary(profile, now);

    expect(netWorth.today).toHaveBeenCalledWith('profile-1', now);
    expect(summary.accounts).toEqual([
      { id: 'a1', name: 'Checking', type: 'DEBIT', balance: 1500.46 },
      { id: 'a2', name: 'Card', type: 'CREDIT', balance: 200 },
    ]);
    expect(summary.totalBalance).toBe(1350.46);
    expect(summary.netWorth).toEqual({
      total: 82350.46,
      accounts: 1500.46,
      cards: -200,
      other: 50,
      investments: 1000,
      assets: 200000,
      loans: -120000,
    });
  });

  it('passes on the budgets of the current UTC month', async () => {
    budgets.getReport.mockResolvedValue({
      items: [{ id: 'food' }, { id: 'dining' }, { id: 'fun' }],
      totals: { available: 380, spent: 390, remaining: 60, overCount: 2 },
    });

    const summary = await service.getSummary(profile, now);

    expect(budgets.getReport).toHaveBeenCalledWith(
      { filterMode: 'month', month: 10, year: 2026 },
      'profile-1',
    );
    expect(summary.budgets).toEqual({
      budgetedCategories: 3,
      overBudgetCount: 2,
      remaining: 60,
    });
  });

  it('counts goals behind schedule and money left to reach them', async () => {
    goals.findAll.mockResolvedValue([
      {
        savedAmount: new Decimal(100),
        targetAmount: new Decimal(1000),
        shouldHaveSaved: 500,
      }, // behind
      {
        savedAmount: new Decimal(900),
        targetAmount: new Decimal(1000),
        shouldHaveSaved: 500,
      }, // ahead
      {
        savedAmount: new Decimal(1200),
        targetAmount: new Decimal(1000),
        shouldHaveSaved: 900,
      }, // completed, over target
      {
        savedAmount: new Decimal(300),
        targetAmount: new Decimal(600),
        shouldHaveSaved: null,
      }, // evergreen: on track
      {
        savedAmount: new Decimal(0),
        targetAmount: new Decimal(500),
        shouldHaveSaved: null,
        settled: true,
      }, // its bill was paid: nothing left to save
    ]);

    const summary = await service.getSummary(profile, now);

    expect(summary.goals).toEqual({
      count: 5,
      totalSaved: 2500,
      totalLeft: 1300,
      behindCount: 1,
    });
  });

  it('reports the latest sync, expiry and the earliest consent countdown', async () => {
    bankSync.getConnections.mockResolvedValue([
      {
        isExpired: false,
        daysRemaining: 40,
        linkedAccounts: [
          { lastSyncedAt: new Date('2026-10-08T06:00:00Z') },
          { lastSyncedAt: null },
        ],
      },
      {
        isExpired: true,
        daysRemaining: 0,
        linkedAccounts: [{ lastSyncedAt: new Date('2026-09-01T06:00:00Z') }],
      },
    ]);

    const summary = await service.getSummary(profile, now);

    expect(summary.bank).toEqual({
      connectionCount: 2,
      lastSyncAt: '2026-10-08T06:00:00.000Z',
      expired: true,
      daysUntilExpiry: 0,
    });
  });

  it('parses the last-import marker and ignores a corrupt one', async () => {
    prisma.setting.findUnique.mockImplementation(({ where }) =>
      Promise.resolve(
        where.key === 'ha_last_import_profile_profile-1'
          ? {
              key: where.key,
              value: JSON.stringify({
                at: '2026-10-09T06:00:00.000Z',
                newCount: 7,
                uncategorizedCount: 2,
              }),
            }
          : null,
      ),
    );
    let summary = await service.getSummary(profile, now);
    expect(summary.lastImport).toEqual({
      at: '2026-10-09T06:00:00.000Z',
      newCount: 7,
      uncategorizedCount: 2,
    });
    expect(summary.currency).toBeNull();

    prisma.setting.findUnique.mockImplementation(({ where }) =>
      Promise.resolve(
        where.key.startsWith('ha_last_import')
          ? { key: where.key, value: '{not json' }
          : null,
      ),
    );
    summary = await service.getSummary(profile, now);
    expect(summary.lastImport).toBeNull();
  });
});
