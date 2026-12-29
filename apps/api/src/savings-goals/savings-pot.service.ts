import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { fromCents, toCents } from '../monthly-balances/ledger';
import { PrismaService } from '../prisma/prisma.service';
import { profileSettingKey } from '../settings/setting-keys';
import { NetWorthService } from '../trends/net-worth.service';
import {
  divide,
  Division,
  GoalFacts,
  WORTH_DIVIDING,
} from './savings-division';
import { ActiveGoal, GoalPaymentsService } from './goal-payments.service';
import { GoalAmountDto, SavingsSourcesDto } from './savings-pot.dto';

/** What turned-down divisions are remembered by: the savings total then. */
export const DIVISION_KEY = 'savings-division|';

export interface SavingsOption {
  kind: 'account' | 'investment';
  id: string;
  name: string;
  amount: number;
  /** Whether it counts as savings. */
  counted: boolean;
}

export interface SavingsPot {
  /** Added up from accounts and investments, or a figure the user keeps. */
  source: 'followed' | 'typed';
  total: number;
  assigned: number;
  /** Below zero when the goals hold more than there is. */
  unassigned: number;
  options: SavingsOption[];
  /** Only for a followed total, and not while it is turned down. */
  division: (Division & { key: string }) | null;
}

/**
 * What there is to fill the savings goals from: the balance of the accounts
 * and investments the user says are savings, or a figure they type in. It
 * suggests how to divide what no goal has yet, and changes nothing by itself.
 */
@Injectable()
export class SavingsPotService {
  constructor(
    private prisma: PrismaService,
    private netWorth: NetWorthService,
    private payments: GoalPaymentsService,
  ) {}

  async get(profileId: string, now = new Date()): Promise<SavingsPot> {
    const savings = { where: { profileId, isSavings: true } } as const;
    const [{ parts }, accounts, investments, goals, typed, declined] =
      await Promise.all([
        this.netWorth.today(profileId, now),
        this.prisma.account.findMany({ ...savings, select: { id: true } }),
        this.prisma.investment.findMany({ ...savings, select: { id: true } }),
        this.goals(profileId, now),
        this.prisma.setting.findUnique({
          where: { key: profileSettingKey(profileId, 'goals_total_savings') },
        }),
        this.prisma.dismissedSuggestion.findMany({
          where: {
            profileId,
            key: { startsWith: DIVISION_KEY },
            OR: [{ until: null }, { until: { gt: now } }],
          },
          select: { key: true },
        }),
      ]);

    const counted = new Set([...accounts, ...investments].map((s) => s.id));
    const options = parts.flatMap((part): SavingsOption[] =>
      part.kind === 'account' || part.kind === 'investment'
        ? [
            {
              kind: part.kind,
              id: part.id!,
              name: part.name,
              amount: part.values[0],
              counted: counted.has(part.id!),
            },
          ]
        : [],
    );
    const followed = options.filter((o) => o.counted);
    const cents = followed.length
      ? followed.reduce((sum, o) => sum + toCents(o.amount), 0)
      : toCents(Number(typed?.value) || 0);
    const assigned = goals.reduce((sum, g) => sum + toCents(g.savedAmount), 0);
    const unassigned = fromCents(cents - assigned);

    // A "not now" holds until more money arrives than there was then
    const arrived = declined.every(
      ({ key }) =>
        cents - Number(key.slice(DIVISION_KEY.length)) >=
        toCents(WORTH_DIVIDING),
    );
    const division =
      followed.length && arrived
        ? divide(
            goals.filter((g) => !g.settled),
            unassigned,
          )
        : null;
    return {
      source: followed.length ? 'followed' : 'typed',
      total: fromCents(cents),
      assigned: fromCents(assigned),
      unassigned,
      options,
      division: division && { ...division, key: `${DIVISION_KEY}${cents}` },
    };
  }

  /** Says which accounts and investments are savings; none: a typed total. */
  async setSources(
    { accountIds, investmentIds }: SavingsSourcesDto,
    profileId: string,
  ) {
    const [accounts, investments] = await Promise.all([
      this.prisma.account.count({
        // What is owed on a card is not savings
        where: { profileId, type: 'DEBIT', id: { in: accountIds } },
      }),
      this.prisma.investment.count({
        where: { profileId, id: { in: investmentIds } },
      }),
    ]);
    if (accounts !== new Set(accountIds).size) {
      throw new NotFoundException('Account not found or access denied');
    }
    if (investments !== new Set(investmentIds).size) {
      throw new NotFoundException('Investment not found');
    }

    const others = (ids: string[]) => ({
      where: { profileId, isSavings: true, id: { notIn: ids } },
      data: { isSavings: false },
    });
    const chosen = (ids: string[]) => ({
      where: { profileId, isSavings: false, id: { in: ids } },
      data: { isSavings: true },
    });
    await this.prisma.$transaction([
      this.prisma.account.updateMany(others(accountIds)),
      this.prisma.account.updateMany(chosen(accountIds)),
      this.prisma.investment.updateMany(others(investmentIds)),
      this.prisma.investment.updateMany(chosen(investmentIds)),
    ]);
    return this.get(profileId);
  }

  /** Puts money no goal has yet into goals, all of it or none. */
  async assign(amounts: GoalAmountDto[], profileId: string, undo = false) {
    const cents = new Map<string, number>();
    for (const { goalId, amount } of amounts) {
      cents.set(goalId, (cents.get(goalId) ?? 0) + toCents(amount));
    }
    const goals = (await this.goals(profileId)).filter((g) => cents.has(g.id));
    if (goals.length !== cents.size) {
      throw new NotFoundException('Savings goal not found or access denied');
    }
    if (!undo) {
      const asked = [...cents.values()].reduce((sum, c) => sum + c, 0);
      const { unassigned } = await this.get(profileId);
      if (asked > toCents(unassigned)) {
        throw new BadRequestException(
          'That is more than the savings no goal has yet',
        );
      }
    }

    await this.prisma.$transaction(
      goals.map(({ id, savedAmount }) => {
        const change = cents.get(id)! * (undo ? -1 : 1);
        return this.prisma.savingsGoal.update({
          where: { id },
          data: {
            savedAmount: fromCents(Math.max(0, toCents(savedAmount) + change)),
          },
        });
      }),
    );
    return this.get(profileId);
  }

  private async goals(
    profileId: string,
    now = new Date(),
  ): Promise<(GoalFacts & Pick<ActiveGoal, 'settled'>)[]> {
    const goals = await this.payments.active(profileId, now);
    return goals.map((goal) => ({
      ...goal,
      targetAmount: goal.targetAmount.toNumber(),
      savedAmount: goal.savedAmount.toNumber(),
    }));
  }
}
