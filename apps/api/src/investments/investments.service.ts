import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/client';
import { PrismaService } from '../prisma/prisma.service';
import { InvestmentFacts, likeness, standing } from './investment-engine';
import {
  allOrNone,
  checkDay,
  dayOf,
  free,
  freePayments,
  paymentOf,
  searchIn,
  textOf,
} from './payments';
import {
  CreateInvestmentDto,
  InvestmentDto,
  InvestmentValueDto,
} from './investments.dto';

/** What a payment that is not one is remembered by, among the suggestions. */
export const dismissedPaymentKey = (
  investmentId: string,
  transactionId: string,
) => `investment-payment:${investmentId}:${transactionId}`;

const WITH_FACTS = {
  values: { orderBy: { day: 'asc' } },
  transactions: {
    orderBy: { date: 'desc' },
    select: {
      id: true,
      date: true,
      amount: true,
      description: true,
      account: { select: { id: true, name: true } },
    },
  },
} satisfies Prisma.InvestmentInclude;

type InvestmentRow = Prisma.InvestmentGetPayload<{
  include: typeof WITH_FACTS;
}>;

/** From the investment's side: what left an account went into it. */
const factsOf = (row: InvestmentRow): InvestmentFacts => ({
  openingAmount: row.openingAmount.toNumber(),
  openingDay: row.openingDay,
  values: row.values.map((v) => ({ day: v.day, value: v.value.toNumber() })),
  moves: row.transactions.map((t) => ({
    day: dayOf(t.date),
    amount: -t.amount.toNumber(),
  })),
});

/** Investments held outside the accounts. See investment-engine.ts. */
@Injectable()
export class InvestmentsService {
  constructor(private prisma: PrismaService) {}

  /** Every investment as it stands today, and the payments that look like it. */
  async findAll(profileId: string, now = new Date()) {
    const rows = await this.load(profileId);
    if (rows.length === 0) return [];
    const [free, dismissed] = await Promise.all([
      freePayments(this.prisma, profileId),
      this.prisma.dismissedSuggestion.findMany({
        where: { profileId, key: { startsWith: 'investment-payment:' } },
        select: { key: true },
      }),
    ]);
    const turnedDown = new Set(dismissed.map((d) => d.key));
    const today = dayOf(now);
    return rows.map((row) => {
      const isLike = likeness(
        row.name,
        row.transactions.map((t) => t.description),
      );
      return {
        id: row.id,
        name: row.name,
        openingAmount: row.openingAmount.toNumber(),
        openingDay: row.openingDay,
        ...standing(factsOf(row), today),
        values: row.values
          .map((v) => ({ day: v.day, value: v.value.toNumber() }))
          .reverse(),
        payments: row.transactions.map(paymentOf),
        likely: free
          .filter(
            (t) =>
              !turnedDown.has(dismissedPaymentKey(row.id, t.id)) &&
              isLike(textOf(t)),
          )
          .map(paymentOf),
      };
    });
  }

  /** What each investment is made of, for net worth. */
  async facts(profileId: string) {
    const rows = await this.load(profileId);
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      facts: factsOf(row),
    }));
  }

  /** Payments to pick from, the newest first. */
  async searchPayments(id: string, profileId: string, search = '') {
    await this.owned(id, profileId);
    return searchIn(await freePayments(this.prisma, profileId), search);
  }

  async create(dto: CreateInvestmentDto, profileId: string) {
    if (dto.worth) checkDay(dto.worth.day);
    if (dto.openingDay) checkDay(dto.openingDay);
    const { id } = await this.prisma.investment.create({
      data: {
        profileId,
        name: dto.name,
        openingAmount: dto.openingAmount ?? 0,
        openingDay: dto.openingDay ?? null,
        ...(dto.worth ? { values: { create: dto.worth } } : {}),
      },
      select: { id: true },
    });
    return { id };
  }

  async update(id: string, dto: Partial<InvestmentDto>, profileId: string) {
    await this.owned(id, profileId);
    if (dto.openingDay) checkDay(dto.openingDay);
    await this.prisma.investment.update({
      where: { id },
      data: {
        name: dto.name,
        openingAmount: dto.openingAmount,
        openingDay: dto.openingDay,
      },
    });
    return { id };
  }

  /** Its payments stay, as the ordinary transactions they were. */
  async remove(id: string, profileId: string) {
    await this.owned(id, profileId);
    await this.prisma.$transaction([
      this.prisma.transaction.updateMany({
        where: { investmentId: id, profileId },
        data: { investmentId: null, isTransfer: false },
      }),
      this.prisma.dismissedSuggestion.deleteMany({
        where: { profileId, key: { startsWith: dismissedPaymentKey(id, '') } },
      }),
      this.prisma.investment.delete({ where: { id } }),
    ]);
    return { id };
  }

  /** Types in what it was worth on a day, over any earlier figure for it. */
  async setValue(id: string, dto: InvestmentValueDto, profileId: string) {
    await this.owned(id, profileId);
    checkDay(dto.day);
    await this.prisma.investmentValue.upsert({
      where: { investmentId_day: { investmentId: id, day: dto.day } },
      create: { investmentId: id, day: dto.day, value: dto.value },
      update: { value: dto.value },
    });
    return { id };
  }

  async removeValue(id: string, day: string, profileId: string) {
    await this.owned(id, profileId);
    await this.prisma.investmentValue.deleteMany({
      where: { investmentId: id, day },
    });
    return { id };
  }

  /**
   * Books payments into the investment. They stop being spending or income,
   * like a transfer: the money is still the user's own.
   */
  async addPayments(id: string, transactionIds: string[], profileId: string) {
    await this.owned(id, profileId);
    const ids = [...new Set(transactionIds)];
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.transaction.updateMany({
        where: { id: { in: ids }, ...free(profileId) },
        data: {
          investmentId: id,
          isTransfer: true,
          transferAccountId: null,
          categoryId: null,
          suggestedCategoryId: null,
          suggestedByRuleId: null,
        },
      });
      allOrNone(count, ids.length);
      return { id };
    });
  }

  async removePayment(id: string, transactionId: string, profileId: string) {
    const { count } = await this.prisma.transaction.updateMany({
      where: { id: transactionId, investmentId: id, profileId },
      data: { investmentId: null, isTransfer: false },
    });
    if (!count) throw new NotFoundException('Transaction not found');
    return { id };
  }

  /** Payments that look like it but are not: not proposed again. */
  async dismissPayments(
    id: string,
    transactionIds: string[],
    profileId: string,
  ) {
    await this.owned(id, profileId);
    for (const transactionId of new Set(transactionIds)) {
      const key = dismissedPaymentKey(id, transactionId);
      await this.prisma.dismissedSuggestion.upsert({
        where: { profileId_key: { profileId, key } },
        create: { profileId, key },
        update: { until: null },
      });
    }
    return { id };
  }

  private load(profileId: string): Promise<InvestmentRow[]> {
    return this.prisma.investment.findMany({
      where: { profileId },
      orderBy: { name: 'asc' },
      include: WITH_FACTS,
    });
  }

  private async owned(id: string, profileId: string) {
    const row = await this.prisma.investment.findFirst({
      where: { id, profileId },
      select: { id: true },
    });
    if (!row) throw new NotFoundException('Investment not found');
  }
}
