import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/client';
import { dayOf } from '../investments/payments';
import { LoansService } from '../loans/loans.service';
import { fromCents, toCents, type Day } from '../monthly-balances/ledger';
import { PrismaService } from '../prisma/prisma.service';
import { RecurringService } from '../recurring/recurring.service';
import { profileSettingKey } from '../settings/setting-keys';
import { Payable, Payment, paymentFor, targetFor } from './goal-payments';
import { FollowDto, PaidDto } from './goal-payments.dto';

/** What a payment that is not the one is remembered by. */
export const GOAL_PAID_KEY = 'goal-paid|';
const paidKey = (goalId: string, paymentId: string) =>
  `${GOAL_PAID_KEY}${goalId}|${paymentId}`;

/** What not wanting a goal for something is remembered by. */
export const goalKey = (kind: Payable['kind'], id: string) =>
  `goal-new|${kind}|${id}`;

type GoalRow = Prisma.SavingsGoalGetPayload<{ include: { category: true } }>;

/** A goal with what it needs now, also when it follows a payment. */
export type ActiveGoal = GoalRow & {
  /** What it saves for, when that sets its amount and day. */
  follows: Pick<Payable, 'kind' | 'id' | 'name' | 'over' | 'every'> | null;
  /** It looks paid: the user has to say whether these savings paid it. */
  payment: (Payment & { key: string }) | null;
  /** It was paid or has nothing left to pay: no more has to be saved for it. */
  settled: boolean;
};

interface Loaded {
  /** As stored. */
  row: GoalRow;
  goal: ActiveGoal;
  payable: Payable | null;
}

const dateOf = (day: Day) => new Date(`${day}T00:00:00.000Z`);

/**
 * The goals that are still being saved for, and those that follow the larger
 * last payment of a loan or a bill. Such a goal takes its amount and day from
 * there on every read, so it can never be out of step.
 *
 * The only one that may write `loanId`, `recurringId` and the fields of a paid
 * goal. When the payment is made it asks, and only then lets the savings go.
 */
@Injectable()
export class GoalPaymentsService {
  constructor(
    private prisma: PrismaService,
    private loans: LoansService,
    private recurring: RecurringService,
  ) {}

  /** Every goal but the paid ones, the nearest date first. */
  async active(profileId: string, now = new Date()): Promise<ActiveGoal[]> {
    return (await this.load(profileId, now)).map(({ goal }) => goal);
  }

  /** Those, and what is worth a goal and has never had one. */
  async overview(profileId: string, now = new Date()) {
    const payables = await this.payables(profileId, now);
    const [loaded, had] = await Promise.all([
      this.load(profileId, now, payables),
      this.prisma.savingsGoal.findMany({
        where: {
          profileId,
          OR: [{ loanId: { not: null } }, { recurringId: { not: null } }],
        },
        select: { loanId: true, recurringId: true },
      }),
    ]);
    return {
      active: loaded.map(({ goal }) => goal),
      suggested: payables.filter(
        (p) =>
          p.worthSaving &&
          !p.over &&
          p.due > dayOf(now) &&
          !had.some((g) => this.isFor(g, p)),
      ),
    };
  }

  private async load(
    profileId: string,
    now: Date,
    known?: Payable[],
  ): Promise<Loaded[]> {
    const goals = await this.prisma.savingsGoal.findMany({
      where: { profileId, paidOn: null },
      include: { category: true },
      orderBy: { targetDate: 'asc' },
    });
    const plain = goals.map((row) => ({
      row,
      goal: { ...row, follows: null, payment: null, settled: false },
      payable: null,
    }));
    if (!goals.some((g) => g.loanId || g.recurringId)) return plain;

    const [payables, declined] = await Promise.all([
      known ?? this.payables(profileId, now),
      this.prisma.dismissedSuggestion.findMany({
        where: { profileId, key: { startsWith: GOAL_PAID_KEY } },
        select: { key: true },
      }),
    ]);
    const no = new Set(declined.map((d) => d.key));
    return goals
      .map((row, i): Loaded => {
        const payable = payables.find((p) => this.isFor(row, p));
        if (!payable) return plain[i];
        const payment = paymentFor(
          payable,
          dayOf(row.targetDate ?? row.startDate),
          (id) => no.has(paidKey(row.id, id)),
        );
        const target = targetFor(payable, payment);
        const { kind, id, name, over, every } = payable;
        const goal = {
          ...row,
          ...(target && {
            targetAmount: new Prisma.Decimal(target.amount),
            targetDate: dateOf(target.due),
          }),
          follows: { kind, id, name, over, every: over ? null : every },
          payment: payment && { ...payment, key: paidKey(row.id, payment.id) },
          settled: !!payment || (kind === 'loan' && over),
        };
        return { row, goal, payable };
      })
      .sort(
        ({ goal: a }, { goal: b }) =>
          (a.targetDate?.getTime() ?? 0) - (b.targetDate?.getTime() ?? 0),
      );
  }

  /** A goal for the last payment of a loan, or for a bill. */
  async follow(
    { loanId, recurringId }: FollowDto,
    profileId: string,
    now = new Date(),
  ) {
    if (!loanId === !recurringId) {
      throw new BadRequestException('Say which loan or bill it is for');
    }
    const link = { loanId: loanId ?? null, recurringId: recurringId ?? null };
    const payable = (await this.payables(profileId, now)).find((p) =>
      this.isFor(link, p),
    );
    if (!payable) {
      throw new NotFoundException('There is no such payment to save for');
    }
    if (payable.over) {
      throw new BadRequestException('There is nothing left to pay');
    }
    const existing = await this.prisma.savingsGoal.findFirst({
      where: {
        profileId,
        paidOn: null,
        ...(loanId ? { loanId } : { recurringId }),
      },
      select: { id: true },
    });
    if (existing) {
      throw new BadRequestException('There is already a goal for it');
    }
    const { id } = await this.prisma.savingsGoal.create({
      data: {
        ...link,
        profileId,
        name: payable.name,
        targetAmount: payable.amount,
        startDate: dateOf(dayOf(now)),
        targetDate: dateOf(payable.due),
      },
    });
    return { id };
  }

  /** From now on it keeps the amount and the day it has. */
  async unfollow(id: string, profileId: string, now = new Date()) {
    const { goal } = await this.following(id, profileId, now);
    await this.prisma.savingsGoal.update({
      where: { id },
      data: {
        loanId: null,
        recurringId: null,
        targetAmount: goal.targetAmount,
        targetDate: goal.targetDate,
      },
    });
    await this.dropped(goal, profileId);
    return { id };
  }

  /** It no longer has a goal because the user said so: do not suggest one. */
  async dropped(
    goal: { loanId: string | null; recurringId: string | null },
    profileId: string,
  ) {
    const { loanId, recurringId } = goal;
    if (!loanId && !recurringId) return;
    const key = loanId
      ? goalKey('loan', loanId)
      : goalKey('bill', recurringId!);
    await this.prisma.dismissedSuggestion.upsert({
      where: { profileId_key: { profileId, key } },
      create: { profileId, key },
      update: { until: null },
    });
  }

  /**
   * It was paid, by these savings unless `fromSavings` is false. The goal lets
   * go of them and stays as a record. A bill comes again, so its goal starts
   * again with what was left over. Without a payment only a loan that has
   * ended can be closed.
   */
  async markPaid(
    id: string,
    { paymentId, fromSavings = true }: PaidDto,
    profileId: string,
    now = new Date(),
  ) {
    const { goal, row, payable } = await this.following(id, profileId, now);
    if (paymentId ? goal.payment?.id !== paymentId : goal.payment) {
      throw new BadRequestException(
        'The payment has changed. Load the page again.',
      );
    }
    if (!goal.payment && !(payable.kind === 'loan' && payable.over)) {
      throw new BadRequestException('It has not been paid yet');
    }
    const paidOn = goal.payment?.day ?? dayOf(goal.targetDate!);
    const paidAmount = goal.payment?.amount ?? goal.targetAmount.toNumber();
    const saved = toCents(goal.savedAmount.toNumber());
    const used = fromSavings ? Math.min(saved, toCents(paidAmount)) : 0;
    const record = { paidOn, paidAmount, paidFromSavings: fromCents(used) };

    return this.prisma.$transaction(async (tx) => {
      await this.moveTypedTotal(tx, profileId, -used);
      if (payable.kind === 'loan') {
        await tx.savingsGoal.update({
          where: { id },
          data: record,
        });
        return { paidId: id };
      }
      const paid = await tx.savingsGoal.create({
        data: {
          ...record,
          profileId,
          name: row.name,
          categoryId: row.categoryId,
          recurringId: row.recurringId,
          startDate: row.startDate,
          targetAmount: row.targetAmount,
          targetDate: row.targetDate,
          savedAmount: row.savedAmount,
        },
      });
      await tx.savingsGoal.update({
        where: { id },
        data: {
          savedAmount: fromCents(saved - used),
          startDate: dateOf(paidOn),
          targetAmount: payable.amount,
          targetDate: dateOf(payable.due),
        },
      });
      return { paidId: paid.id };
    });
  }

  /** Takes that back: the goal is asked about again. */
  async markUnpaid(paidId: string, profileId: string) {
    const paid = await this.prisma.savingsGoal.findFirst({
      where: { id: paidId, profileId, paidOn: { not: null } },
    });
    if (!paid) {
      throw new NotFoundException('Savings goal not found or access denied');
    }
    const others = paid.recurringId
      ? await this.prisma.savingsGoal.findMany({
          where: {
            profileId,
            recurringId: paid.recurringId,
            id: { not: paidId },
          },
          select: { id: true, paidOn: true, savedAmount: true },
        })
      : [];
    if (others.some((g) => g.paidOn && g.paidOn > paid.paidOn!)) {
      throw new BadRequestException('Only the latest one can be taken back');
    }
    const used = toCents(paid.paidFromSavings?.toNumber() ?? 0);
    const current = others.find((g) => !g.paidOn);
    await this.prisma.$transaction(async (tx) => {
      await this.moveTypedTotal(tx, profileId, used);
      if (!current) {
        await tx.savingsGoal.update({
          where: { id: paidId },
          data: { paidOn: null, paidAmount: null, paidFromSavings: null },
        });
        return;
      }
      await tx.savingsGoal.update({
        where: { id: current.id },
        data: {
          savedAmount: fromCents(
            toCents(current.savedAmount.toNumber()) + used,
          ),
          startDate: paid.startDate,
          targetDate: paid.targetDate,
          targetAmount: paid.targetAmount,
        },
      });
      await tx.savingsGoal.delete({ where: { id: paidId } });
    });
    return { id: current?.id ?? paidId };
  }

  /** The ones that were paid, the latest first. */
  async paid(profileId: string) {
    const rows = await this.prisma.savingsGoal.findMany({
      where: { profileId, paidOn: { not: null } },
      orderBy: [{ paidOn: 'desc' }, { createdAt: 'desc' }],
    });
    const seen = new Set<string>();
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      kind: row.recurringId ? 'bill' : row.loanId ? 'loan' : null,
      paidOn: row.paidOn!,
      amount: row.paidAmount?.toNumber() ?? 0,
      fromSavings: row.paidFromSavings?.toNumber() ?? 0,
      /** Only the latest one of a bill can be taken back. */
      latest:
        !row.recurringId ||
        (!seen.has(row.recurringId) && !!seen.add(row.recurringId)),
    }));
  }

  private isFor(
    goal: { loanId: string | null; recurringId: string | null },
    { kind, id }: Payable,
  ) {
    return (kind === 'loan' ? goal.loanId : goal.recurringId) === id;
  }

  private async following(id: string, profileId: string, now: Date) {
    const found = (await this.load(profileId, now)).find(
      ({ row }) => row.id === id,
    );
    if (!found) {
      throw new NotFoundException('Savings goal not found or access denied');
    }
    const { payable } = found;
    if (!payable) {
      throw new BadRequestException('This goal does not follow a payment');
    }
    return { ...found, payable };
  }

  private async payables(profileId: string, now: Date): Promise<Payable[]> {
    const [loans, bills] = await Promise.all([
      this.loans.lastPayments(profileId, now),
      this.recurring.getBills(profileId, now),
    ]);
    return [
      ...loans.map((loan) => ({
        kind: 'loan' as const,
        id: loan.id,
        name: loan.name,
        amount: loan.amount,
        due: loan.endsOn,
        over: loan.paidOff,
        worthSaving: true,
        payments: loan.paidBy ? [loan.paidBy] : [],
        early: null,
        every: null,
      })),
      ...bills.map(({ seldom, large, ...bill }) => ({
        ...bill,
        kind: 'bill' as const,
        worthSaving: seldom && large,
      })),
    ];
  }

  /**
   * A total the user types in does not notice that money left. Followed
   * accounts do.
   */
  private async moveTypedTotal(
    tx: Prisma.TransactionClient,
    profileId: string,
    cents: number,
  ) {
    if (!cents) return;
    const where = { profileId, isSavings: true };
    if (
      (await tx.account.count({ where })) ||
      (await tx.investment.count({ where }))
    ) {
      return;
    }
    const key = profileSettingKey(profileId, 'goals_total_savings');
    const typed = await tx.setting.findUnique({ where: { key } });
    if (!typed) return;
    const total = Math.max(0, toCents(Number(typed.value) || 0) + cents);
    await tx.setting.update({
      where: { key },
      data: { value: String(fromCents(total)) },
    });
  }
}
