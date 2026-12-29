import { Injectable } from '@nestjs/common';
import { addMonths, monthOf } from '../budgets/budget-engine';
import { AssetsService } from '../assets/assets.service';
import { InvestmentsService } from '../investments/investments.service';
import { LoansService } from '../loans/loans.service';
import { BalancesService } from '../monthly-balances/balances.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  firstDay,
  monthEnds,
  NetWorthFacts,
  netWorthParts,
  totalsAt,
} from './net-worth';

const dayOf = (date: Date) => date.toISOString().slice(0, 10);

@Injectable()
export class NetWorthService {
  constructor(
    private prisma: PrismaService,
    private balances: BalancesService,
    private investments: InvestmentsService,
    private assets: AssetsService,
    private loans: LoansService,
  ) {}

  /** At the end of each of the last `months` months (or all), and today. */
  async history(profileId: string, months?: number, now = new Date()) {
    const facts = await this.load(profileId);
    const today = dayOf(now);
    const thisMonth = monthOf(now);
    const recorded = firstDay(facts)?.slice(0, 7) ?? thisMonth;
    const asked = months ? addMonths(thisMonth, 1 - months) : recorded;
    const days = monthEnds(asked > recorded ? asked : recorded, today);
    const parts = netWorthParts(facts, days);
    return {
      points: days.map((day, i) => ({ day, ...totalsAt(parts, i) })),
      parts,
    };
  }

  /** Today's figure in its parts, and each account on its own. */
  async today(profileId: string, now = new Date()) {
    const parts = netWorthParts(await this.load(profileId), [dayOf(now)]);
    return { totals: totalsAt(parts, 0), parts };
  }

  private async load(profileId: string): Promise<NetWorthFacts> {
    const [accounts, entries, allStarts, investments, assets, loans] =
      await Promise.all([
        this.prisma.account.findMany({
          where: { profileId },
          orderBy: { name: 'asc' },
          select: {
            id: true,
            name: true,
            type: true,
            initialBalance: true,
            isWallet: true,
            monthlyBalances: { select: { month: true, balance: true } },
          },
        }),
        this.prisma.transaction.findMany({
          where: { profileId },
          select: { date: true, amount: true, accountId: true },
        }),
        this.balances.allAccountsStarts(profileId),
        this.investments.facts(profileId),
        this.assets.facts(profileId),
        this.loans.facts(profileId),
      ]);
    return {
      accounts: accounts.map((a) => ({
        id: a.id,
        name: a.name,
        type: a.type,
        initialBalance: a.initialBalance.toNumber(),
        isWallet: a.isWallet,
        monthly: a.monthlyBalances.map((m) => ({
          month: m.month,
          balance: m.balance.toNumber(),
        })),
      })),
      allStarts,
      entries: entries.map((t) => ({
        day: dayOf(t.date),
        amount: t.amount.toNumber(),
        accountId: t.accountId,
      })),
      investments,
      assets,
      loans,
    };
  }
}
