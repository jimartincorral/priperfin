import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { addMonths as addToMonth, monthOf } from '../budgets/budget-engine';
import type { AssetKind } from '../generated/client';
import { checkDay, dayOf } from '../investments/payments';
import { addMonths } from '../loans/loan-engine';
import { LoansService } from '../loans/loans.service';
import { spendingOf } from '../loans/spending';
import {
  addDays,
  fromCents,
  toCents,
  type Day,
} from '../monthly-balances/ledger';
import { PrismaService } from '../prisma/prisma.service';
import { monthlyCost } from '../recurring/recurring-engine';
import { RecurringService } from '../recurring/recurring.service';
import { AssetCostsDto, PaymentCostDto, ReadingDto } from './asset-costs.dto';
import {
  type Cost,
  COST_MONTHS,
  type CostRow,
  costsPerAsset,
  costYears,
  figuresOf,
  kmPerYear,
  lastYear,
  maybePrice,
  type PartKind,
  partsOf,
  perKm,
  soldOn,
} from './asset-costs';
import { firstDayOf, type AssetFacts } from './asset-engine';
import { likelyCosts } from './likely-costs';

/** How far back the shops say what a category is for. */
const LIKELY_MONTHS = 24;

export interface CostPayment {
  id: string;
  day: Day;
  description: string;
  amount: number;
}

export interface CostPart {
  kind: PartKind;
  /** The loan, the bill or the category; null: it has none. */
  id: string | null;
  name: string | null;
  icon: string | null;
  amount: number;
  payments: CostPayment[];
}

export interface CostYear {
  from: Day;
  /** The last day of it. */
  to: Day;
  months: number;
  total: number;
  perMonth: number;
  lost: number;
  gained: number;
}

export interface AssetCost {
  id: string;
  name: string;
  kind: AssetKind;
  /** The day it became theirs. */
  since: Day | null;
  soldOn: Day | null;
  /** Something was said to be a cost of it. */
  chosen: boolean;
  /** Whether it is known how its value changes. */
  changes: boolean;
  /** The last twelve complete months, or fewer; null: too soon. */
  year:
    | (CostYear & {
        /** What left the accounts per month, loan payments whole. */
        paidPerMonth: number;
        parts: CostPart[];
      })
    | null;
  /** Each calendar year it was theirs, the newest first. */
  years: CostYear[];
  /** The newest first. */
  readings: Array<{ day: Day; km: number }>;
  km: { perYear: number; each: number; fuel: number | null } | null;
  /** Large payments from when it was bought: were they part of the price? */
  asks: CostPayment[];
  /** What probably belongs to it and was not said yet. */
  likely: AssetCostsDto;
}

export interface AssetCosts {
  assets: AssetCost[];
  categories: Array<{
    id: string;
    name: string;
    icon: string;
    parentId: string | null;
    /** Only what is booked in it, not in its subcategories. */
    assetId: string | null;
    isFuel: boolean;
    /** What is booked in it per month, on average. */
    own: number;
  }>;
  bills: Array<{
    id: string;
    name: string;
    ended: boolean;
    assetId: string | null;
    monthly: number;
  }>;
  loans: Array<{ id: string; name: string; assetId: string | null }>;
}

const paymentOf = ({ id, day, description, cost }: Cost): CostPayment => ({
  id,
  day,
  description,
  amount: fromCents(cost),
});

/** What a home or a car costs. How it counts is in asset-costs.ts. */
@Injectable()
export class AssetCostsService {
  constructor(
    private prisma: PrismaService,
    private loans: LoansService,
    private recurring: RecurringService,
  ) {}

  async overview(profileId: string, now = new Date()): Promise<AssetCosts> {
    const today = dayOf(now);
    const [assets, categories, bills, loans, first] = await Promise.all([
      this.prisma.asset.findMany({
        where: { profileId },
        orderBy: { name: 'asc' },
        include: {
          values: { orderBy: { day: 'asc' } },
          readings: { orderBy: { day: 'desc' } },
        },
      }),
      this.prisma.category.findMany({
        where: { profileId, type: 'EXPENSE' },
        orderBy: { name: 'asc' },
        select: {
          id: true,
          name: true,
          icon: true,
          parentId: true,
          assetId: true,
          isFuel: true,
        },
      }),
      this.prisma.recurringPayment.findMany({
        where: { profileId, status: { not: 'DISMISSED' } },
        orderBy: { name: 'asc' },
        select: {
          id: true,
          name: true,
          status: true,
          amount: true,
          cadence: true,
          assetId: true,
        },
      }),
      this.prisma.loan.findMany({
        where: { profileId },
        orderBy: { name: 'asc' },
        select: { id: true, name: true, assetId: true },
      }),
      this.prisma.transaction.findFirst({
        where: { profileId },
        orderBy: { date: 'asc' },
        select: { date: true },
      }),
    ]);
    if (!assets.length) return { assets: [], categories: [], bills: [], loans };

    // The first month recorded is seldom a whole one
    const recordedFrom: Day | null =
      first && `${addToMonth(monthOf(first.date), 1)}-01`;
    const { rows, shops, loanCategories } = await this.payments(
      profileId,
      first && bills.some((b) => b.assetId) ? first.date : null,
      now,
    );
    const linked = <T extends { id: string; assetId: string | null }>(
      list: T[],
    ) =>
      new Map(
        list.flatMap(({ id, assetId }) => (assetId ? [[id, assetId]] : [])),
      );
    const costs = costsPerAsset(rows, {
      loans: linked(loans),
      bills: linked(bills),
      categories: linked(categories),
    });
    const fuel = new Set(categories.filter((c) => c.isFuel).map((c) => c.id));
    const named = {
      loan: new Map(loans.map((l) => [l.id, { name: l.name, icon: null }])),
      bill: new Map(bills.map((b) => [b.id, { name: b.name, icon: null }])),
      category: new Map(categories.map((c) => [c.id, c])),
    };

    const facts = new Map<string, AssetFacts>(
      assets.map((a) => [
        a.id,
        {
          yearlyChange: a.yearlyChange?.toNumber() ?? null,
          values: a.values.map(({ day, value }) => ({
            day,
            value: value.toNumber(),
          })),
        },
      ]),
    );
    const likely = likelyCosts({
      assets: assets.filter((a) => !soldOn(facts.get(a.id)!, today)),
      categories,
      bills: bills.filter((b) => b.status === 'ACTIVE'),
      payments: shops,
      loans: [...loanCategories].flatMap(([categoryId, ids]) =>
        [...ids].map((id) => ({
          categoryId,
          assetId: loans.find((l) => l.id === id)?.assetId ?? null,
        })),
      ),
    });
    const likelyFor = (id: string): AssetCostsDto => {
      const mine = (map: Map<string, string>) =>
        [...map].filter(([, owner]) => owner === id).map(([key]) => key);
      const categoryIds = mine(likely.categories);
      return {
        categoryIds,
        recurringIds: mine(likely.bills),
        fuelIds: categoryIds.filter((key) => likely.fuel.has(key)),
      };
    };

    return {
      assets: assets.map(({ id, name, kind, readings, yearlyChange }) => {
        const own = facts.get(id)!;
        const mine = costs.get(id) ?? [];
        const yearOf = (span: Parameters<typeof partsOf>[1]) => {
          const { total, lost, gained, paid } = figuresOf(
            mine,
            own,
            span,
            today,
          );
          const each = (cents: number) =>
            fromCents(Math.round(cents / span.months));
          return {
            from: span.from,
            to: addDays(span.until, -1),
            months: Math.round(span.months * 10) / 10,
            total: fromCents(total),
            perMonth: each(total),
            lost: fromCents(lost),
            gained: fromCents(gained),
            paidPerMonth: each(paid),
          };
        };
        const span = lastYear(own, recordedFrom, today);
        const year = span && {
          ...yearOf(span),
          parts: partsOf(mine, span).map(
            ({ kind: part, of, cost, payments }): CostPart => {
              const what =
                part === 'none' || !of ? undefined : named[part].get(of);
              return {
                kind: part,
                id: of,
                name: what?.name ?? null,
                icon: what?.icon ?? null,
                amount: fromCents(cost),
                payments: payments.map(paymentOf),
              };
            },
          ),
        };
        const driven = kmPerYear(readings);
        const four = (cents: number) => Math.round(cents * 100) / 10_000;
        return {
          id,
          name,
          kind,
          since: firstDayOf(own),
          soldOn: soldOn(own, today),
          chosen:
            [...categories, ...bills].some((c) => c.assetId === id) ||
            mine.some((c) => c.byHand),
          changes: yearlyChange !== null || own.values.length > 1,
          year,
          years: costYears(own, recordedFrom, today).map((s) => {
            const { paidPerMonth: _, ...rest } = yearOf(s);
            return rest;
          }),
          readings: readings.map(({ day, km }) => ({ day, km })),
          km:
            driven && span && year
              ? {
                  perYear: Math.round(driven),
                  each: four(perKm(toCents(year.total), span, driven)),
                  fuel: fuel.size
                    ? four(
                        perKm(
                          figuresOf(
                            mine.filter(
                              (c) => c.categoryId && fuel.has(c.categoryId),
                            ),
                            own,
                            span,
                            today,
                          ).spent,
                          span,
                          driven,
                        ),
                      ) || null
                    : null,
                }
              : null,
          asks: maybePrice(mine, own).map(paymentOf),
          likely: likelyFor(id),
        };
      }),
      ...this.choices(categories, bills, rows, recordedFrom, today),
      loans,
    };
  }

  /** What can be said to be a cost of one, and what it comes to per month. */
  private choices(
    categories: Array<Omit<AssetCosts['categories'][number], 'own'>>,
    bills: Array<{
      id: string;
      name: string;
      status: string;
      assetId: string | null;
      amount: { toNumber(): number };
      cadence: Parameters<typeof monthlyCost>[1];
    }>,
    rows: CostRow[],
    recordedFrom: Day | null,
    today: Day,
  ): Pick<AssetCosts, 'categories' | 'bills'> {
    const until = `${today.slice(0, 7)}-01`;
    const yearAgo = addMonths(until, -COST_MONTHS);
    const from =
      recordedFrom && recordedFrom > yearAgo ? recordedFrom : yearAgo;
    let months = 0;
    while (addMonths(from, months + 1) <= until) months++;
    const spent = new Map<string, number>();
    for (const { day, loanId, lines } of rows) {
      // A loan says itself what it is for
      if (loanId || day < from || day >= until) continue;
      for (const { categoryId, cost } of lines) {
        if (!categoryId) continue;
        spent.set(categoryId, (spent.get(categoryId) ?? 0) + cost);
      }
    }
    return {
      categories: categories.map((c) => ({
        ...c,
        own: months
          ? fromCents(Math.max(0, Math.round((spent.get(c.id) ?? 0) / months)))
          : 0,
      })),
      bills: bills.map(({ status, amount, cadence, ...b }) => ({
        ...b,
        ended: status === 'ENDED',
        monthly: fromCents(toCents(monthlyCost(amount.toNumber(), cadence))),
      })),
    };
  }

  /**
   * Every payment that can be a cost, the shops of the recent ones, and the
   * categories the loans are in.
   */
  private async payments(
    profileId: string,
    /** Since when to look for the payments of bills; null: no need to. */
    billsFrom: Date | null,
    now: Date,
  ) {
    const months = billsFrom
      ? (now.getUTCFullYear() - billsFrom.getUTCFullYear()) * 12 +
        now.getUTCMonth() -
        billsFrom.getUTCMonth() +
        1
      : 0;
    const [transactions, oneOff, billOf] = await Promise.all([
      this.prisma.transaction.findMany({
        where: {
          profileId,
          // Of a loan, also what only paid off the debt
          OR: [{ isTransfer: false }, { loanId: { not: null } }],
        },
        select: {
          id: true,
          date: true,
          amount: true,
          debtPart: true,
          description: true,
          loanId: true,
          assetId: true,
          assetLeftOut: true,
          merchantCategoryCode: true,
          category: { select: { id: true, type: true } },
          splits: {
            select: {
              amount: true,
              category: { select: { id: true, type: true } },
            },
          },
        },
      }),
      this.loans.oneOffPayments(profileId),
      billsFrom
        ? this.recurring.paymentsOf(profileId, months, now)
        : new Map<string, string>(),
    ]);
    const recent = addMonths(dayOf(now), -LIKELY_MONTHS);
    const shops: Array<{ categoryId: string | null; mcc: string | null }> = [];
    const loanCategories = new Map<string, Set<string>>();
    const rows = transactions.flatMap((t): CostRow[] => {
      const day = dayOf(t.date);
      const row = {
        id: t.id,
        day,
        description: t.description,
        assetId: t.assetId,
        leftOut: t.assetLeftOut,
        loanId: t.loanId,
        recurringId: billOf.get(t.id) ?? null,
      };
      if (t.loanId) {
        const cost = -toCents(spendingOf(t));
        const paid = oneOff.has(t.id) ? 0 : -toCents(t.amount.toNumber());
        const categoryId = t.category?.id ?? null;
        if (categoryId) {
          const ids = loanCategories.get(categoryId) ?? new Set();
          loanCategories.set(categoryId, ids.add(t.loanId));
        }
        return [{ ...row, lines: [{ categoryId, cost, paid }] }];
      }
      const lines = (t.splits.length ? t.splits : [t]).flatMap((line) => {
        const { category } = line;
        const cost = -toCents(line.amount.toNumber());
        // As in the reports: income and money for goals are no spending, and
        // money in without a category is income waiting for one
        if (category ? category.type !== 'EXPENSE' : cost < 0) return [];
        const categoryId = category?.id ?? null;
        if (day >= recent)
          shops.push({ categoryId, mcc: t.merchantCategoryCode });
        return [{ categoryId, cost, paid: cost }];
      });
      return lines.length ? [{ ...row, lines }] : [];
    });
    return { rows, shops, loanCategories };
  }

  /** Replaces what was said before about categories and bills. */
  async setCosts(id: string, dto: AssetCostsDto, profileId: string) {
    await this.owned(id, profileId);
    const categoryIds = [...new Set(dto.categoryIds)];
    const recurringIds = [...new Set(dto.recurringIds)];
    const fuelIds = dto.fuelIds.filter((c) => categoryIds.includes(c));
    const [categories, bills] = await Promise.all([
      this.prisma.category.count({
        where: { id: { in: categoryIds }, profileId, type: 'EXPENSE' },
      }),
      this.prisma.recurringPayment.count({
        where: { id: { in: recurringIds }, profileId },
      }),
    ]);
    if (categories !== categoryIds.length || bills !== recurringIds.length) {
      throw new NotFoundException(
        'One of these categories or bills is no longer there. Load the page again.',
      );
    }
    await this.prisma.$transaction([
      this.prisma.category.updateMany({
        where: { profileId, assetId: id, id: { notIn: categoryIds } },
        data: { assetId: null, isFuel: false },
      }),
      this.prisma.category.updateMany({
        where: { profileId, id: { in: categoryIds } },
        data: { assetId: id, isFuel: false },
      }),
      this.prisma.category.updateMany({
        where: { profileId, id: { in: fuelIds } },
        data: { isFuel: true },
      }),
      this.prisma.recurringPayment.updateMany({
        where: { profileId, assetId: id, id: { notIn: recurringIds } },
        data: { assetId: null },
      }),
      this.prisma.recurringPayment.updateMany({
        where: { profileId, id: { in: recurringIds } },
        data: { assetId: id },
      }),
    ]);
    return { id };
  }

  /** Says it for one payment alone, or takes that back. */
  async setPayment(
    transactionId: string,
    { assetId, leftOut }: PaymentCostDto,
    profileId: string,
  ) {
    if (assetId) await this.owned(assetId, profileId);
    const payment = await this.prisma.transaction.findFirst({
      where: { id: transactionId, profileId },
      select: { isTransfer: true, loanId: true },
    });
    if (!payment) {
      throw new NotFoundException('Transaction not found or access denied');
    }
    if (payment.isTransfer || payment.loanId) {
      throw new BadRequestException(
        'Only an expense can be a cost of your home or car',
      );
    }
    await this.prisma.transaction.update({
      where: { id: transactionId },
      data: { assetId, assetLeftOut: !assetId && leftOut },
    });
    return { id: transactionId };
  }

  /** One a day. With `was`, the one of that day was typed in wrong. */
  async setReading(
    id: string,
    { day, km, was = day }: ReadingDto,
    profileId: string,
  ) {
    await this.owned(id, profileId);
    checkDay(day);
    const others = await this.prisma.odometerReading.findMany({
      where: { assetId: id, day: { not: was } },
      select: { day: true, km: true },
    });
    if (others.some((r) => r.day === day)) {
      throw new BadRequestException('There is already a reading for that day');
    }
    if (others.some((r) => (r.day < day ? r.km > km : r.km < km))) {
      throw new BadRequestException(
        'An odometer never goes back: this does not fit another reading',
      );
    }
    await this.prisma.odometerReading.upsert({
      where: { assetId_day: { assetId: id, day: was } },
      create: { assetId: id, day, km },
      update: { day, km },
    });
    return { id };
  }

  async removeReading(id: string, day: string, profileId: string) {
    await this.owned(id, profileId);
    await this.prisma.odometerReading.deleteMany({
      where: { assetId: id, day },
    });
    return { id };
  }

  private async owned(id: string, profileId: string) {
    const row = await this.prisma.asset.findFirst({
      where: { id, profileId },
      select: { id: true },
    });
    if (!row) throw new NotFoundException('Not found among your valuables');
  }
}
