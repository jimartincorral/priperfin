import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { EarlyRepayment, LoanChangeKind, Prisma } from '../generated/client';
import { PrismaService } from '../prisma/prisma.service';
import { addDays, fromCents } from '../monthly-balances/ledger';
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
  likelyRepayments,
  LoanChangeFacts,
  LoanFacts,
  LoanHistory,
  LoanPayment,
  loanStanding,
  loanYears,
  saysWhat,
  startOf,
  Ways,
} from './loan-engine';
import { LoanChangeDto, LoanDto } from './loans.dto';
import { forLog } from '../log-error';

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
      earlyRepayment: true,
      isTransfer: true,
      account: { select: { id: true, name: true } },
    },
  },
} satisfies Prisma.LoanInclude;

/** A payment that is no longer in a loan. */
export const LEFT = {
  loanId: null,
  debtPart: null,
  earlyRepayment: null,
  isTransfer: false,
};

type LoanRow = Prisma.LoanGetPayload<{ include: typeof WITH_FACTS }>;
/** A payment as it is, and as the engine looks at it. */
type OpenPayment = { row: PaymentRow; as: ReturnType<typeof candidateOf> };
/** `no`: the user said it is none of that loan's. */
type Open = ((loanId: string) => OpenPayment[]) & {
  no: (loanId: string, id: string) => boolean;
};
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

const loanPaymentOf = (
  t: PaymentRow & { earlyRepayment?: EarlyRepayment | null },
): LoanPayment => ({
  id: t.id,
  day: dayOf(t.date),
  amount: -t.amount.toNumber(),
  answer: t.earlyRepayment ?? null,
  says: saysWhat(textOf(t)),
});

const candidateOf = (t: PaymentRow) => ({
  ...loanPaymentOf(t),
  text: textOf(t),
});

const factsOf = (row: LoanRow): LoanFacts => ({
  amount: row.amount.toNumber(),
  firstPayment: row.firstPayment,
  months: row.months,
  rate: row.rate.toNumber(),
  finalPayment: row.finalPayment?.toNumber() ?? null,
  reviewMonths: row.reviewMonths,
  firstReview: row.firstReview,
  changes: row.changes.map(changeOf),
  payments: row.transactions.map(loanPaymentOf),
});

/** The payment that left nothing owed. */
const payerOf = (row: LoanRow, history: LoanHistory) =>
  row.transactions.find((t) => {
    const day = dayOf(t.date);
    return history.owed(day) === 0 && history.owed(addDays(day, -1)) > 0;
  });

/** An early repayment the user has to say the effect of. */
export interface RepaymentQuestion {
  /** The payment's, or that of the change when it was typed in. */
  id: string;
  /**
   * 'linked' is in the loan already, 'new' is not yet, and 'typed' was typed
   * in the other way than its payments since then say.
   */
  from: 'linked' | 'new' | 'typed';
  day: string;
  /** As a positive figure. */
  amount: number;
  description: string | null;
  accountName: string | null;
  /** The next payment and the end, each way. */
  sooner: { amount: number; endsOn: string };
  lower: { amount: number; endsOn: string };
  /** What the payments since then say. */
  guess: 'SOONER' | 'LOWER' | null;
}

/**
 * Loans, and which payments are theirs. How a loan runs is in loan-engine.ts.
 *
 * The only one that may set `loanId`, `debtPart` and `earlyRepayment`: what a
 * payment paid off is kept with it, so reports and budgets can leave that part
 * out, and worked out again whenever something about the loan or its payments
 * changes (`settle`).
 */
@Injectable()
export class LoansService implements OnApplicationBootstrap {
  private readonly logger = new Logger(LoansService.name);

  constructor(private prisma: PrismaService) {}

  /** What each payment paid off may be worked out better than it was before. */
  async onApplicationBootstrap() {
    await this.settleAll();
  }

  /**
   * After an update or a restored backup: what an older version stored may be
   * wrong. Never in the way of either.
   */
  async settleAll(profileId?: string) {
    try {
      const loans = await this.prisma.loan.findMany({
        where: { profileId },
        select: { id: true },
      });
      for (const { id } of loans) await this.settle(id);
    } catch (error) {
      this.logger.warn(`Could not check the loans: ${forLog(error)}`);
    }
  }

  /**
   * Every loan as it stands today, and the payments that look like its own.
   * Its own screen and the suggestions both ask for it.
   */
  findAll(profileId: string, now = new Date()) {
    const today = dayOf(now);
    return this.prisma.untilChanged(`loans|${profileId}|${today}`, () =>
      this.findAllNow(profileId, today),
    );
  }

  private async findAllNow(profileId: string, today: string) {
    const rows = await this.load(profileId);
    if (rows.length === 0) return [];
    const open = await this.open(profileId, rows);
    return rows.map((row) => {
      const facts = factsOf(row);
      const history = new LoanHistory(facts);
      const likely = this.likely(row, history, open, today);
      return {
        id: row.id,
        name: row.name,
        assetId: row.assetId,
        amount: facts.amount,
        startsOn: history.start,
        firstPayment: row.firstPayment,
        months: row.months,
        firstRate: facts.rate,
        finalPayment: facts.finalPayment ?? null,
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
            // Only an early repayment that is not among the changes has one
            ...(history.isEarly(t.id) ? { answer: t.earlyRepayment } : {}),
          };
        }),
        likely: likely.map(paymentOf),
        questions: this.questions(
          row,
          history,
          open,
          new Set(likely.map((t) => t.id)),
          rows.filter((other) => other !== row).map((other) => other.name),
          today,
        ),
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
        data: LEFT,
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

  async addPayments(
    id: string,
    transactionIds: string[],
    profileId: string,
    earlyRepayment: EarlyRepayment | null = null,
  ) {
    await this.owned(id, profileId);
    const ids = [...new Set(transactionIds)];
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.transaction.updateMany({
        where: { id: { in: ids }, ...free(profileId), amount: { lt: 0 } },
        // A transfer to an account that is not here: the loan is where it went
        data: {
          loanId: id,
          earlyRepayment,
          isTransfer: false,
          transferAccountId: null,
        },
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
        data: LEFT,
      });
      if (!count) throw new NotFoundException('Transaction not found');
      await this.settle(id, tx);
    });
    return { id };
  }

  /**
   * What an early repayment changed, or that it is not one. `repaymentId` is a
   * question's id: a payment, in the loan or not yet, or a change that was
   * typed in. Null takes the answer back.
   */
  async answer(
    id: string,
    repaymentId: string,
    answer: EarlyRepayment | null,
    profileId: string,
  ) {
    await this.owned(id, profileId);
    const says = answer === 'SOONER' || answer === 'LOWER';
    const payment = await this.prisma.transaction.findFirst({
      where: { id: repaymentId, profileId, loanId: id },
      select: { id: true },
    });
    if (payment) {
      await this.prisma.$transaction(async (tx) => {
        await tx.transaction.update({
          where: { id: repaymentId },
          data: { earlyRepayment: answer },
        });
        await this.settle(id, tx);
      });
      return { id };
    }

    if (says) {
      const change = {
        id: repaymentId,
        loanId: id,
        kind: LoanChangeKind.EXTRA,
      };
      const { count } = await this.prisma.loanChange.updateMany({
        where: change,
        data: { shorter: answer === 'SOONER' },
      });
      if (count) await this.settle(id);
      else await this.addPayments(id, [repaymentId], profileId, answer);
    }
    if (answer === 'NO') {
      await this.dismissPayments(id, [repaymentId], profileId);
    } else {
      await this.prisma.dismissedSuggestion.deleteMany({
        where: { profileId, key: dismissedPaymentKey(id, repaymentId) },
      });
    }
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
   * The payments that do not come back month after month: early repayments,
   * and the larger last one of a loan that has one.
   */
  async oneOffPayments(profileId: string): Promise<Set<string>> {
    const ids = new Set<string>();
    for (const row of await this.load(profileId)) {
      const history = new LoanHistory(factsOf(row));
      for (const [id, { kind }] of history.shares) {
        if (kind === 'extra') ids.add(id);
      }
      const last = row.finalPayment && payerOf(row, history);
      if (last) ids.add(last.id);
    }
    return ids;
  }

  /**
   * The larger last payment of each loan that has one: what it comes to, when
   * it is due, and the payment that left nothing owed once there is one.
   */
  async lastPayments(profileId: string, now = new Date()) {
    const today = dayOf(now);
    return (await this.load(profileId)).flatMap((row) => {
      const agreed = row.finalPayment?.toNumber();
      if (!agreed) return [];
      const facts = factsOf(row);
      const history = new LoanHistory(facts);
      const { lastAmount, endsOn, owed } = loanStanding(history, facts, today);
      if (!endsOn) return [];
      const paidOff = owed === 0;
      const payer = paidOff ? payerOf(row, history) : undefined;
      return [
        {
          id: row.id,
          name: row.name,
          // Rounding the others leaves cents in it; the contract says no such
          amount:
            paidOff || Math.abs(lastAmount - agreed) < 1 ? agreed : lastAmount,
          endsOn,
          paidOff,
          paidBy: payer
            ? {
                id: payer.id,
                day: dayOf(payer.date),
                amount: -payer.amount.toNumber(),
                description: payer.description,
              }
            : null,
        },
      ];
    });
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
      this.logger.warn(`Could not add loan payments: ${forLog(error)}`);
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
  private async open(profileId: string, rows: LoanRow[]): Promise<Open> {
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
    const keys = new Set(dismissed.map((d) => d.key));
    const no = (loanId: string, id: string) =>
      keys.has(dismissedPaymentKey(loanId, id));
    const all = payments.map((row) => ({ row, as: candidateOf(row) }));
    return Object.assign(
      (loanId: string) => all.filter(({ row }) => !no(loanId, row.id)),
      { no },
    );
  }

  private likely(
    row: LoanRow,
    history: LoanHistory,
    open: Open,
    today: string,
  ): PaymentRow[] {
    const payments = open(row.id);
    const found = new Set(
      likelyPayments(
        row.name,
        history,
        row.transactions.map(candidateOf),
        payments.map((t) => t.as),
        today,
      ),
    );
    return payments.flatMap(({ row: t }) => (found.has(t.id) ? [t] : []));
  }

  /** The early repayments to ask about, the newest first. */
  private questions(
    row: LoanRow,
    history: LoanHistory,
    open: Open,
    likely: Set<string>,
    others: string[],
    today: string,
  ): RepaymentQuestion[] {
    const free = open(row.id).filter((t) => !likely.has(t.row.id));
    const found = new Set(
      likelyRepayments(
        row.name,
        history,
        row.transactions.map(candidateOf),
        free.map((t) => t.as),
        others,
        today,
      ),
    );
    const ask = (
      from: RepaymentQuestion['from'],
      { id, day, amount }: { id: string; day: string; amount: number },
      ways: Ways | null,
      payment?: PaymentRow,
    ): RepaymentQuestion[] =>
      ways
        ? [
            {
              id,
              from,
              day,
              amount,
              description: payment?.description ?? null,
              accountName: payment?.account?.name ?? null,
              sooner: {
                ...ways.sooner,
                amount: fromCents(ways.sooner.amount),
              },
              lower: { ...ways.lower, amount: fromCents(ways.lower.amount) },
              guess:
                ways.guess === null ? null : ways.guess ? 'SOONER' : 'LOWER',
            },
          ]
        : [];
    return [
      ...history.payments
        .filter((p) => history.unclear(p))
        .flatMap((p) =>
          ask(
            'linked',
            p,
            history.ways(p),
            row.transactions.find((t) => t.id === p.id),
          ),
        ),
      ...free
        .filter((t) => found.has(t.row.id))
        .flatMap(({ row: t, as }) => ask('new', as, history.ways(as), t)),
      ...row.changes.flatMap((c, i) => {
        const change = history.changes[i];
        if (change.kind !== 'EXTRA' || open.no(row.id, c.id)) return [];
        const ways = history.ways(change);
        return ways && ways.guess !== null && ways.guess !== change.shorter
          ? ask('typed', { ...change, id: c.id }, ways)
          : [];
      }),
    ].sort((a, b) => b.day.localeCompare(a.day));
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
      finalPayment: dto.finalPayment ?? null,
      reviewMonths: variable ? dto.reviewMonths : null,
      firstReview: variable ? dto.firstReview : null,
      followPayments: dto.followPayments,
    };
  }

  private async check(dto: LoanDto, profileId: string) {
    checkDay(dto.firstPayment, true);
    if (dto.firstReview) checkDay(dto.firstReview, true);
    if (dto.finalPayment && dto.finalPayment > dto.amount) {
      throw new BadRequestException(
        'The last payment cannot be more than what was borrowed',
      );
    }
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
