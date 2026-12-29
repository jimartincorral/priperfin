import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ReportsService } from '../reports/reports.service';
import { SavingsGoalsService } from '../savings-goals/savings-goals.service';
import { BankSyncService } from '../bank-sync/bank-sync.service';
import { RecurringService } from '../recurring/recurring.service';
import { SuggestionsService } from '../suggestions/suggestions.service';
import { BudgetsService } from '../budgets/budgets.service';
import { NetWorthService } from '../trends/net-worth.service';
import type { NetWorthTotals } from '../trends/net-worth';
import { GetReportsDto } from '../reports/dto/get-reports.dto';
import { currentUtcMonth } from '../transactions/date-ranges';
import { getGoalStatus } from '../savings-goals/goal-status';

/** What the Home Assistant integration polls, one document per profile. */
export interface HaSummary {
  profile: { id: string; name: string };
  currency: string | null;
  appVersion: string | null;
  generatedAt: string;
  uncategorizedCount: number;
  pendingSuggestions: number;
  month: {
    year: number;
    month: number;
    income: number;
    expenses: number;
    net: number;
  };
  /** A credit card's balance is what is owed on it. */
  accounts: Array<{ id: string; name: string; type: string; balance: number }>;
  /** The money in every account, less what is owed on the cards. */
  totalBalance: number;
  /** That, and the investments. Cards count as minus here. */
  netWorth: NetWorthTotals;
  budgets: {
    budgetedCategories: number;
    overBudgetCount: number;
    /** Left to spend this month, so without the yearly budgets. */
    remaining: number;
  };
  goals: {
    count: number;
    totalSaved: number;
    totalLeft: number;
    behindCount: number;
  };
  /** Recurring payments. `alerts` keys are stable, so each is announced once. */
  bills: Awaited<ReturnType<RecurringService['getSummary']>>;
  bank: {
    connectionCount: number;
    lastSyncAt: string | null;
    expired: boolean;
    daysUntilExpiry: number | null;
  };
  lastImport: {
    at: string;
    newCount: number;
    uncategorizedCount: number;
  } | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

@Injectable()
export class HaSummaryService {
  constructor(
    private prisma: PrismaService,
    private netWorth: NetWorthService,
    private reports: ReportsService,
    private goals: SavingsGoalsService,
    private bankSync: BankSyncService,
    private recurring: RecurringService,
    private budgets: BudgetsService,
    private suggestions: SuggestionsService,
  ) {}

  async getSummary(
    profile: { id: string; name: string },
    now = new Date(),
  ): Promise<HaSummary> {
    const profileId = profile.id;
    const { year, month, gte, lt } = currentUtcMonth(now);

    const [
      currencySetting,
      uncategorizedCount,
      pendingSuggestions,
      monthTotals,
      worth,
      budgets,
      goals,
      connections,
      markerSetting,
      bills,
    ] = await Promise.all([
      this.prisma.setting.findUnique({ where: { key: 'currency' } }),
      this.prisma.transaction.count({
        // Cash nobody explained asks for that, not for a category.
        where: {
          profileId,
          categoryId: null,
          isTransfer: false,
          cashKey: null,
        },
      }),
      this.suggestions.countRules(profileId, now),
      this.reports.getCashFlowTotals(profileId, { gte, lt }),
      this.netWorth.today(profileId, now),
      this.budgets.getReport(
        { filterMode: 'month', month, year } as GetReportsDto,
        profileId,
      ),
      this.goals.findAll(profileId),
      this.bankSync.getConnections(profileId),
      this.prisma.setting.findUnique({
        where: { key: `ha_last_import_profile_${profileId}` },
      }),
      this.recurring.getSummary(profileId, now),
    ]);

    // Balances: the figures the Expenses screen and Reports show.
    const accounts = worth.parts.flatMap((part) =>
      part.id && (part.kind === 'account' || part.kind === 'card')
        ? [
            {
              id: part.id,
              name: part.name,
              type: part.kind === 'card' ? 'CREDIT' : 'DEBIT',
              balance: round2(
                part.kind === 'card' ? -part.values[0] : part.values[0],
              ),
            },
          ]
        : [],
    );

    // Goals
    let totalSaved = 0;
    let totalLeft = 0;
    let behindCount = 0;
    for (const goal of goals) {
      const saved = goal.savedAmount.toNumber();
      const target = goal.targetAmount.toNumber();
      totalSaved += saved;
      if (!goal.settled) totalLeft += Math.max(0, target - saved);
      if (
        getGoalStatus({
          savedAmount: saved,
          targetAmount: target,
          shouldHaveSaved: goal.shouldHaveSaved,
        }) === 'behind'
      ) {
        behindCount++;
      }
    }

    // Bank sync
    const syncTimes = connections
      .flatMap((c) => c.linkedAccounts.map((a) => a.lastSyncedAt))
      .filter((d): d is Date => !!d)
      .map((d) => d.getTime());
    const bank = {
      connectionCount: connections.length,
      lastSyncAt: syncTimes.length
        ? new Date(Math.max(...syncTimes)).toISOString()
        : null,
      expired: connections.some((c) => c.isExpired),
      daysUntilExpiry: connections.length
        ? Math.min(...connections.map((c) => c.daysRemaining))
        : null,
    };

    let lastImport: HaSummary['lastImport'] = null;
    if (markerSetting?.value) {
      try {
        const parsed = JSON.parse(markerSetting.value);
        if (parsed && typeof parsed.at === 'string') {
          lastImport = {
            at: parsed.at,
            newCount: Number(parsed.newCount) || 0,
            uncategorizedCount: Number(parsed.uncategorizedCount) || 0,
          };
        }
      } catch {
        lastImport = null;
      }
    }

    return {
      profile: { id: profile.id, name: profile.name },
      currency: currencySetting?.value || null,
      appVersion: process.env.PRIPERFIN_VERSION || null,
      generatedAt: now.toISOString(),
      uncategorizedCount,
      pendingSuggestions,
      month: {
        year,
        month,
        income: monthTotals.income,
        expenses: monthTotals.expenses,
        net: monthTotals.net,
      },
      accounts,
      totalBalance: round2(
        worth.totals.accounts + worth.totals.cards + worth.totals.other,
      ),
      netWorth: worth.totals,
      budgets: {
        budgetedCategories: budgets.items.length,
        overBudgetCount: budgets.totals.overCount,
        remaining: budgets.totals.remaining,
      },
      goals: {
        count: goals.length,
        totalSaved: round2(totalSaved),
        totalLeft: round2(totalLeft),
        behindCount,
      },
      bills,
      bank,
      lastImport,
    };
  }
}
