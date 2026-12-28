import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { LoanChangeKind, Prisma } from '../generated/client';
import { PrismaService } from '../prisma/prisma.service';
import { fromCents } from '../monthly-balances/ledger';
import { wording } from '../investments/investment-engine';
import {
  allOrNone,
  checkDay,
  dayOf,
  free,
  freePayments,
  paymentOf,
  PaymentRow,
  searchIn,
  textOf,
} from '../investments/payments';
import {
  likelyPayments,
  LoanChangeFacts,
  LoanFacts,
  LoanHistory,
  loanStanding,
  loanYears,
  startOf,
} from './loan-engine';
import { LoanChangeDto, LoanDto } from './loans.dto';

/** What a payment that is not one is remembered by, among the suggestions. */
const dismissedPaymentKey = (loanId: string, transactionId: string) =>
  `loan-payment:${loanId}:${transactionId}`;

const WITH_FACTS = {
  changes: { orderBy: [{ day: 'asc' }, { createdAt: 'asc' }] },
  transactions: {
    orderBy: { date: 'desc' },
    select: {
      id: true,
      date: true,
      amount: true,
      description: true,
      notes: true,
      merchant: true,
      debtPart: true,
      isTransfer: true,
      account: { select: { id: true, name: true } },
    },
  },
} satisfies Prisma.LoanInclude;

type LoanRow = Prisma.LoanGetPayload<{ include: typeof WITH_FACTS }>;
type Db = PrismaService | Prisma.TransactionClient;

const changeOf = (c: LoanRow['changes'][number]): LoanChangeFacts => {
  switch (c.kind) {
    case LoanChangeKind.RATE:
      return { kind: 'RATE', day: c.day, rate: c.rate?.toNumber() ?? 0 };
    case LoanChangeKind.EXTRA:
      return {
        kind: 'EXTRA',
        day: c.day,
        amount: c.amount?.toNumber() ?? 0,
        shorter: c.shorter,
      };
    case LoanChangeKind.BALANCE:
      return {
        kind: 'BALANCE',
        day: c.day,
        amount: c.amount?.toNumber() ?? 0,
        months: c.months,
      };
  }
};

const factsOf = (row: LoanRow): LoanFacts => ({
  amount: row.amount.toNumber(),
  firstPayment: row.firstPayment,
  months: row.months,
  rate: row.rate.toNumber(),
  reviewMonths: row.reviewMonths,
  firstReview: row.firstReview,
  changes: row.changes.map(changeOf),
  payments: row.transactions.map((t) => ({
    id: t.id,
    day: dayOf(t.date),
    amount: -t.amount.toNumber(),
  })),
});

const candidateOf = (t: PaymentRow) => ({
  id: t.id,
  day: dayOf(t.date),
  amount: -t.amount.toNumber(),
  text: textOf(t),
});

/**
 * Loans, and which payments are theirs. How a loan runs is in loan-engine.ts.
 *
 * The only one that may set `loanId` and `debtPart`: what a payment paid off is
 * kept with it, so reports and budgets can leave that part out, and worked out
 * again whenever something about the loan or its payments changes (`settle`).
 */
@Injectable()
export class LoansService {
  private readonly logger = new Logger(LoansService.name);

  constructor(private prisma: PrismaService) {}

  /** Every loan as it stands today, and the payments that look like its own. */
  async findAll(profileId: string, now = new Date()) {
    const rows = await this.load(profileId);
    if (rows.length === 0) return [];
    const open = await this.open(profileId, rows);
    const today = dayOf(now);
    return rows.map((row) => {
      const facts = factsOf(row);
      const history = new LoanHistory(facts);
      return {
        id: row.id,
        name: row.name,
        assetId: row.assetId,
        amount: facts.amount,
        startsOn: history.start,
        firstPayment: row.firstPayment,
        months: row.months,
        firstRate: facts.rate,
        reviewMonths: row.reviewMonths,
        firstReview: row.firstReview,
        followPayments: row.followPayments,
        ...loanStanding(history, facts, today),
        changes: row.changes.map((c) => ({ id: c.id, ...changeOf(c) })),
        years: loanYears(history),
        payments: row.transactions.map((t) => {
          const share = history.shares.get(t.id)!;
          return {
            ...paymentOf(t),
            kind: share.kind,
            interest: fromCents(share.interest),
            debt: fromCents(share.debt),
          };
        }),
        likely: this.likely(row, history, open, today).map(paymentOf),
      };
    });
  }

  /** What each loan is made of, for net worth. */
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
    const payments = await freePayments(this.prisma, profileId, {
      amount: { lt: 0 },
    });
    return searchIn(payments, search);
  }

  async create(dto: LoanDto, profileId: string) {
    await this.check(dto, profileId);
    const { id } = await this.prisma.loan.create({
      data: { ...this.dataOf(dto), profileId },
      select: { id: true },
    });
    return { id };
  }

  async update(id: string, dto: LoanDto, profileId: string) {
    const { changes } = await this.owned(id, profileId);
    await this.check(dto, profileId);
    const start = startOf(dto);
    if (changes.some((c) => c.day < start)) {
      throw new BadRequestException(
        'Something about this loan is dated before it starts',
      );
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.loan.update({ where: { id }, data: this.dataOf(dto) });
      await this.settle(id, tx);
    });
    return { id };
  }

  /** Its payments stay, as the ordinary ones they were. */
  async remove(id: string, profileId: string) {
    await this.owned(id, profileId);
    await this.prisma.$transaction([
      this.prisma.transaction.updateMany({
        where: { loanId: id, profileId },
        data: { loanId: null, debtPart: null, isTransfer: false },
      }),
      this.prisma.dismissedSuggestion.deleteMany({
        where: { profileId, key: { startsWith: dismissedPaymentKey(id, '') } },
      }),
      this.prisma.loan.delete({ where: { id } }),
    ]);
    return { id };
  }

  /** A new rate, an early repayment, or what the bank says is owed. */
  async setChange(id: string, dto: LoanChangeDto, profileId: string) {
    const loan = await this.owned(id, profileId);
    // A bank says what the next rate is before it applies.
    checkDay(dto.day, dto.kind === 'RATE');
    if (dto.day < startOf(loan)) {
      throw new BadRequestException('That day is before the loan starts');
    }
    const data = {
      rate: dto.kind === 'RATE' ? dto.rate! : null,
      amount: dto.kind === 'RATE' ? null : dto.amount!,
      shorter: dto.kind === 'EXTRA' && (dto.shorter ?? false),
      months: dto.kind === 'BALANCE' ? (dto.months ?? null) : null,
    };
    await this.prisma.$transaction(async (tx) => {
      const key = { loanId: id, day: dto.day, kind: dto.kind };
      await tx.loanChange.upsert({
        where: { loanId_day_kind: key },
        create: { ...key, ...data },
        update: data,
      });
      await this.settle(id, tx);
    });
    return { id };
  }

  async removeChange(id: string, changeId: string, profileId: string) {
    await this.owned(id, profileId);
    await this.prisma.$transaction(async (tx) => {
      await tx.loanChange.deleteMany({ where: { id: changeId, loanId: id } });
      await this.settle(id, tx);
    });
    return { id };
  }

  async addPayments(id: string, transactionIds: string[], profileId: string) {
    await this.owned(id, profileId);
    const ids = [...new Set(transactionIds)];
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.transaction.updateMany({
        where: { id: { in: ids }, ...free(profileId), amount: { lt: 0 } },
        // A transfer to an account that is not here: the loan is where it went
        data: { loanId: id, isTransfer: false, transferAccountId: null },
      });
      allOrNone(count, ids.length);
      await this.settle(id, tx);
    });
    return { id };
  }

  async removePayment(id: string, transactionId: string, profileId: string) {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.transaction.updateMany({
        where: { id: transactionId, loanId: id, profileId },
        data: { loanId: null, debtPart: null, isTransfer: false },
      });
      if (!count) throw new NotFoundException('Transaction not found');
      await this.settle(id, tx);
    });
    return { id };
  }

  /** Payments that look like its own but are not: not proposed again. */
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

  /**
   * Adds new payments to the loans the user asked it for: only those that read
   * like one already in it. The rest is left to be suggested. Runs after
   * transactions arrive, and never makes that fail.
   */
  async followPayments(profileId: string, now = new Date()): Promise<number> {
    try {
      const rows = (await this.load(profileId)).filter(
        (row) => row.followPayments && row.transactions.length > 0,
      );
      let added = 0;
      for (const row of rows) {
        const known = new Set(row.transactions.map((t) => wording(textOf(t))));
        const found = this.likely(
          row,
          new LoanHistory(factsOf(row)),
          await this.open(profileId, [row]),
          dayOf(now),
        ).filter((t) => known.has(wording(textOf(t))));
        if (found.length === 0) continue;
        await this.addPayments(
          row.id,
          found.map((t) => t.id),
          profileId,
        );
        added += found.length;
      }
      return added;
    } catch (error) {
      this.logger.warn(`Could not add loan payments: ${error?.message}`);
      return 0;
    }
  }

  /**
   * Works out again how much of each payment was interest, and stores it with
   * the payment. One that only paid off debt is no spending at all, so it is
   * flagged like a transfer, which takes it out of the reports.
   */
  async settle(id: string, db: Db = this.prisma) {
    const row = await db.loan.findUnique({
      where: { id },
      include: WITH_FACTS,
    });
    if (!row) return;
    const { shares } = new LoanHistory(factsOf(row));
    for (const t of row.transactions) {
      const { debt, interest } = shares.get(t.id)!;
      const debtPart = fromCents(0 - debt);
      const isTransfer = debt > 0 && interest === 0;
      if (t.debtPart?.toNumber() === debtPart && t.isTransfer === isTransfer) {
        continue;
      }
      await db.transaction.update({
        where: { id: t.id },
        data: {
          debtPart,
          isTransfer,
          ...(isTransfer
            ? {
                categoryId: null,
                suggestedCategoryId: null,
                suggestedByRuleId: null,
              }
            : {}),
        },
      });
    }
  }

  private load(profileId: string): Promise<LoanRow[]> {
    return this.prisma.loan.findMany({
      where: { profileId },
      orderBy: { name: 'asc' },
      include: WITH_FACTS,
    });
  }

  /** What could still be a payment of these loans, per loan. */
  private async open(profileId: string, rows: LoanRow[]) {
    const from = rows.map(startOf).sort()[0];
    const [payments, dismissed] = await Promise.all([
      freePayments(this.prisma, profileId, {
        amount: { lt: 0 },
        date: { gte: new Date(`${from}T00:00:00.000Z`) },
      }),
      this.prisma.dismissedSuggestion.findMany({
        where: { profileId, key: { startsWith: 'loan-payment:' } },
        select: { key: true },
      }),
    ]);
    const no = new Set(dismissed.map((d) => d.key));
    return (loanId: string) =>
      payments.filter((t) => !no.has(dismissedPaymentKey(loanId, t.id)));
  }

  private likely(
    row: LoanRow,
    history: LoanHistory,
    open: (loanId: string) => PaymentRow[],
    today: string,
  ): PaymentRow[] {
    const payments = open(row.id);
    const found = new Set(
      likelyPayments(
        row.name,
        history,
        row.transactions.map(candidateOf),
        payments.map(candidateOf),
        today,
      ),
    );
    return payments.filter((t) => found.has(t.id));
  }

  private dataOf(dto: LoanDto) {
    const variable = Boolean(dto.reviewMonths && dto.firstReview);
    return {
      name: dto.name,
      assetId: dto.assetId ?? null,
      amount: dto.amount,
      firstPayment: dto.firstPayment,
      months: dto.months,
      rate: dto.rate,
      reviewMonths: variable ? dto.reviewMonths : null,
      firstReview: variable ? dto.firstReview : null,
      followPayments: dto.followPayments,
    };
  }

  private async check(dto: LoanDto, profileId: string) {
    checkDay(dto.firstPayment, true);
    if (dto.firstReview) checkDay(dto.firstReview, true);
    if (dto.assetId) {
      const asset = await this.prisma.asset.findFirst({
        where: { id: dto.assetId, profileId },
        select: { id: true },
      });
      if (!asset) throw new BadRequestException('What it paid for is not here');
    }
  }

  private async owned(id: string, profileId: string) {
    const row = await this.prisma.loan.findFirst({
      where: { id, profileId },
      select: {
        id: true,
        firstPayment: true,
        changes: { select: { day: true } },
      },
    });
    if (!row) throw new NotFoundException('Loan not found');
    return row;
  }
}
