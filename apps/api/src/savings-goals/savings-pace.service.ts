import { Injectable } from '@nestjs/common';
import { round2 } from '../budgets/budget-engine';
import { dayOf } from '../investments/payments';
import { PrismaService } from '../prisma/prisma.service';
import { GoalPaymentsService } from './goal-payments.service';
import { dueDay } from './savings-division';
import {
  enough,
  type ExceptionalMove,
  forecast,
  type GoalForecast,
  missed,
  type PacedGoal,
  type PaceMonth,
  paceOf,
  type SavingsMove,
} from './savings-pace';
import { SavingsPotService } from './savings-pot.service';

export interface SavingsPace {
  /** What is put in on average, per month; null while it cannot be known. */
  monthly: number | null;
  /** The complete months that comes from, oldest first. */
  months: PaceMonth[];
  /** The first month in which it is known; null when nothing ever moved. */
  knownFrom: string | null;
  /** Taken out for goals that were paid, which the months leave out. */
  forGoals: number;
  /** Exceptional money that left and that arrived, left out as well. */
  exceptional: { out: number; in: number };
  /** Per month, for every goal to be full in time; null when all will be. */
  enough: number | null;
  /** Only the goals that are not full yet. */
  goals: Array<GoalForecast & { missed: boolean }>;
}

/**
 * What really reached the accounts and investments the savings goals follow,
 * and when each goal is full if it goes on like that. Stores nothing.
 */
@Injectable()
export class SavingsPaceService {
  constructor(
    private prisma: PrismaService,
    private pot: SavingsPotService,
    private payments: GoalPaymentsService,
  ) {}

  /** Null when the savings are a figure the user types in. */
  async get(profileId: string, now = new Date()): Promise<SavingsPace | null> {
    const pot = await this.pot.get(profileId, now);
    if (pot.source === 'typed') return null;

    const today = dayOf(now);
    const counted = pot.options.filter((o) => o.counted);
    const [moves, exceptional, paid, active] = await Promise.all([
      this.moves(profileId, counted),
      this.exceptional(profileId, counted),
      this.prisma.savingsGoal.findMany({
        where: {
          profileId,
          paidOn: { not: null },
          paidFromSavings: { gt: 0 },
        },
        select: { paidOn: true, paidAmount: true, paidFromSavings: true },
      }),
      this.payments.active(profileId, now),
    ]);
    const spent = paid.map((goal) => ({
      day: goal.paidOn!,
      amount: goal.paidFromSavings!.toNumber(),
    }));
    // One a goal paid for is left out as that
    const own = (e: ExceptionalMove) =>
      !paid.some(
        (goal) =>
          goal.paidOn === e.day && goal.paidAmount?.toNumber() === -e.amount,
      );
    const { soFar, arrivedBy, ...known } = paceOf(
      moves,
      spent,
      today,
      exceptional.filter(own),
    );
    const { monthly } = known;
    if (monthly === null) return { ...known, enough: null, goals: [] };

    const goals = active.map(
      (goal): PacedGoal => ({
        ...goal,
        targetAmount: goal.targetAmount.toNumber(),
        savedAmount: goal.savedAmount.toNumber(),
        pays: goal.follows && { every: goal.follows.every },
      }),
    );
    const savings = { unassigned: pot.unassigned, monthly, soFar, arrivedBy };
    const dated = new Set(
      goals.filter((g) => !g.isEvergreen && dueDay(g)).map((g) => g.id),
    );
    return {
      ...known,
      enough: enough(goals, savings, today),
      goals: forecast(goals, savings, today).map((f) => ({
        ...f,
        missed: missed(f, dated.has(f.goalId)),
      })),
    };
  }

  /** What the user marked as such, or the parts of it. */
  private async exceptional(
    profileId: string,
    sources: Array<{ kind: 'account' | 'investment'; id: string }>,
  ): Promise<ExceptionalMove[]> {
    const accounts = new Set(
      sources.filter((s) => s.kind === 'account').map((s) => s.id),
    );
    const rows = await this.prisma.transaction.findMany({
      where: {
        profileId,
        isTransfer: false,
        OR: [
          { exceptional: true },
          { splits: { some: { exceptional: true } } },
        ],
      },
      select: {
        date: true,
        amount: true,
        accountId: true,
        splits: { where: { exceptional: true }, select: { amount: true } },
      },
    });
    return rows.map((t) => ({
      day: dayOf(t.date),
      amount: (t.splits.length ? t.splits : [t]).reduce(
        (total, line) => round2(total + line.amount.toNumber()),
        0,
      ),
      direct: !!t.accountId && accounts.has(t.accountId),
    }));
  }

  /** A payment into an investment that is saved in counts there as put in. */
  private async moves(
    profileId: string,
    sources: Array<{ kind: 'account' | 'investment'; id: string }>,
  ): Promise<SavingsMove[]> {
    const ids = (kind: string) =>
      sources.filter((s) => s.kind === kind).map((s) => s.id);
    const accounts = ids('account');
    const investments = ids('investment');
    const rows = await this.prisma.transaction.findMany({
      where: {
        profileId,
        OR: [
          { accountId: { in: accounts } },
          { investmentId: { in: investments } },
        ],
      },
      select: { date: true, amount: true, accountId: true, investmentId: true },
    });
    return rows.flatMap((t) => {
      const day = dayOf(t.date);
      const amount = t.amount.toNumber();
      return [
        ...(t.accountId && accounts.includes(t.accountId)
          ? [{ day, amount }]
          : []),
        ...(t.investmentId && investments.includes(t.investmentId)
          ? [{ day, amount: -amount }]
          : []),
      ];
    });
  }
}
