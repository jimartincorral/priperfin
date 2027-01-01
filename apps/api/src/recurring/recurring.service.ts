import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PayeesService } from '../payees/payees.service';
import { PrismaService } from '../prisma/prisma.service';
import { CategoryType, Prisma, RecurringPayment } from '../generated/client';
import { normalizeIban } from '../bank-sync/iban';
import { CreateRecurringDto, UpdateRecurringDto } from './recurring.dto';
import {
  addDays,
  addMonths,
  Cadence,
  earlyDays,
  everyMonths,
  HISTORY_MONTHS,
  LedgerRow,
  median,
  monthlyCost,
  normalizePayee,
  suggest,
  track,
  Tracked,
  TrackedState,
  TrackOptions,
  utcDay,
} from './recurring-engine';

const round2 = (n: number) => Math.round(n * 100) / 100;
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

function parseDay(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? '')) {
    throw new BadRequestException('Dates must be YYYY-MM-DD');
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || isoDay(date) !== value) {
    throw new BadRequestException(`${value} is not a date`);
  }
  return date;
}

/** Something about a recurring payment the user should look at. */
export type AlertKind = 'due_soon' | 'late' | 'price_change' | 'charged_again';
export interface RecurringAlert {
  /** Stays the same while the alert is about the same thing. */
  key: string;
  kind: AlertKind;
  id: string;
  name: string;
  amount: number;
  previousAmount: number | null;
  date: string;
}

export interface CategoryView {
  id: string;
  name: string;
  icon: string;
  type: CategoryType;
  /** Set when it is a subcategory: the top-level one it belongs to. */
  parentName: string | null;
}

/** Days before a due date it is announced. */
const DUE_SOON_DAYS = 3;
/** Those that come so seldom that one can be saved for. */
export const SELDOM: Cadence[] = ['YEARLY', 'SEMIANNUAL'];
/** What part of a usual month's spending makes a bill a large one. */
const LARGE = 0.1;

@Injectable()
export class RecurringService {
  constructor(
    private prisma: PrismaService,
    private payees: PayeesService,
  ) {}

  // ---- Reading ----

  private toTracked(row: RecurringPayment): Tracked {
    return { ...row, amount: row.amount.toNumber() };
  }

  private load(profileId: string, now: Date, months = HISTORY_MONTHS) {
    const today = utcDay(now);
    return this.prisma.untilChanged(
      `recurring|${profileId}|${isoDay(today)}|${months}`,
      () => this.loadNow(profileId, today, months),
    );
  }

  private async loadNow(profileId: string, today: Date, months: number) {
    const [rows, transactions, accounts, newest] = await Promise.all([
      this.prisma.recurringPayment.findMany({
        where: { profileId },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.transaction.findMany({
        where: {
          profileId,
          // A loan's repayment charged on its own is flagged as a transfer
          OR: [{ isTransfer: false }, { loanId: { not: null } }],
          cashKey: null,
          amount: { lt: 0 },
          date: { gte: addMonths(today, -months) },
        },
        select: {
          id: true,
          date: true,
          amount: true,
          description: true,
          counterpartyIban: true,
          merchantCategoryCode: true,
          accountId: true,
          categoryId: true,
          pending: true,
        },
      }),
      this.prisma.account.findMany({
        where: { profileId },
        select: { id: true, lastSyncedAt: true, bankAccountUid: true },
      }),
      this.prisma.transaction.groupBy({
        by: ['accountId'],
        where: { profileId },
        _max: { date: true },
      }),
    ]);

    const ledger: LedgerRow[] = transactions.map((t) => ({
      id: t.id,
      date: utcDay(t.date),
      amount: -t.amount.toNumber(),
      description: t.description,
      iban: t.counterpartyIban,
      mcc: t.merchantCategoryCode,
      accountId: t.accountId,
      categoryId: t.categoryId,
      pending: t.pending,
    }));

    // How far each account's data reaches: a synced one to its last sync, any
    // other to its newest transaction.
    const until = new Map<string | null, Date>();
    for (const g of newest) {
      if (g._max.date) until.set(g.accountId, utcDay(g._max.date));
    }
    const overall = [...until.values()].reduce(
      (a, b) => (b > a ? b : a),
      new Date(0),
    );
    for (const a of accounts) {
      if (a.bankAccountUid && a.lastSyncedAt) {
        until.set(a.id, utcDay(a.lastSyncedAt));
      }
    }
    const options: TrackOptions = {
      today,
      knownUntil: (accountId) =>
        (accountId ? until.get(accountId) : undefined) ?? overall,
      months,
    };

    const tracked = rows.map((r) => this.toTracked(r));
    const { states, used } = track(tracked, ledger, options);
    return { today, rows, tracked, ledger, options, states, used };
  }

  /**
   * The categories by id, named the way the reports and the Simulator name
   * them: the top-level one, and the subcategory of it if there is one.
   */
  private async loadCategories(profileId: string) {
    const rows = await this.prisma.category.findMany({
      where: { profileId },
      select: { id: true, name: true, icon: true, type: true, parentId: true },
    });
    const byId = new Map(rows.map((c) => [c.id, c]));
    return new Map<string, CategoryView>(
      rows.map((c) => [
        c.id,
        {
          id: c.id,
          name: c.name,
          icon: c.icon,
          type: c.type,
          parentName: (c.parentId && byId.get(c.parentId)?.name) || null,
        },
      ]),
    );
  }

  private toView(
    row: RecurringPayment,
    state: TrackedState,
    categories: Map<string, CategoryView>,
  ) {
    const last = state.payments[state.payments.length - 1] ?? null;
    return {
      id: row.id,
      name: row.name,
      status: row.status,
      cadence: row.cadence,
      amount: row.amount.toNumber(),
      amountVaries: row.amountVaries,
      matchText: row.matchText,
      matchIban: row.matchIban,
      state: state.state,
      dueDate: isoDay(state.dueDate),
      nextDate: isoDay(state.nextDate),
      expected: state.expected,
      monthlyCost: round2(monthlyCost(state.expected, row.cadence)),
      priceChange: state.priceChange && {
        ...state.priceChange,
        date: isoDay(state.priceChange.date),
      },
      chargedAfterEnd: state.chargedAfterEnd && {
        date: isoDay(state.chargedAfterEnd.date),
        amount: state.chargedAfterEnd.amount,
      },
      endedAt: row.endedAt ? isoDay(row.endedAt) : null,
      category: categories.get(last?.categoryId ?? '') ?? null,
      accountId: last?.accountId ?? null,
      // Newest first
      payments: state.payments
        .map((p) => ({ id: p.id, date: isoDay(p.date), amount: p.amount }))
        .reverse(),
    };
  }

  /** Which bill each transaction of the last `months` was a payment of. */
  async paymentsOf(
    profileId: string,
    months: number,
    now = new Date(),
  ): Promise<Map<string, string>> {
    const { rows, states } = await this.load(profileId, now, months);
    return new Map(
      rows
        .filter((r) => r.status !== 'DISMISSED')
        .flatMap((r) =>
          states.get(r.id)!.payments.map((p) => [p.id, r.id] as const),
        ),
    );
  }

  /** Everything the app shows: tracked payments, suggestions and totals. */
  async getOverview(profileId: string, now = new Date()) {
    const [data, categories, book] = await Promise.all([
      this.load(profileId, now),
      this.loadCategories(profileId),
      this.payees.book(profileId),
    ]);
    const payments = data.rows
      .filter((r) => r.status !== 'DISMISSED')
      .map((r) => this.toView(r, data.states.get(r.id)!, categories));
    const suggestions = suggest(
      data.tracked,
      data.ledger,
      data.used,
      data.options,
    ).map((s) => {
      const last = s.payments[s.payments.length - 1];
      const shown = book.shown(last);
      return {
        name: shown.id || book.tidy ? shown.name : s.name,
        cadence: s.cadence,
        amount: s.amount,
        amountVaries: s.amountVaries,
        anchorDate: isoDay(s.anchorDate),
        nextDate: isoDay(s.nextDate),
        monthlyCost: round2(monthlyCost(s.amount, s.cadence)),
        matchText: s.matchText,
        matchIban: s.matchIban,
        category: categories.get(last.categoryId ?? '') ?? null,
        accountId: last.accountId,
        payments: s.payments
          .map((p) => ({ id: p.id, date: isoDay(p.date), amount: p.amount }))
          .reverse(),
      };
    });
    return {
      today: isoDay(data.today),
      summary: this.summarise(data),
      payments,
      suggestions,
    };
  }

  private summarise({
    today,
    rows,
    states,
  }: Awaited<ReturnType<RecurringService['load']>>) {
    const monthStart = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1),
    );
    const monthEnd = addDays(addMonths(monthStart, 1), -1);
    let monthly = 0;
    let dueThisMonth = 0;
    let paidThisMonth = 0;
    let activeCount = 0;
    let next: { id: string; name: string; amount: number; date: Date } | null =
      null;
    const alerts: RecurringAlert[] = [];

    for (const row of rows) {
      const s = states.get(row.id)!;
      const alert = (
        kind: AlertKind,
        date: Date,
        amount: number,
        previousAmount: number | null = null,
      ) =>
        alerts.push({
          key: `${row.id}:${kind}:${isoDay(date)}`,
          kind,
          id: row.id,
          name: row.name,
          amount,
          previousAmount,
          date: isoDay(date),
        });

      if (row.status === 'ENDED' && s.chargedAfterEnd) {
        alert(
          'charged_again',
          s.chargedAfterEnd.date,
          s.chargedAfterEnd.amount,
        );
      }
      if (row.status !== 'ACTIVE') continue;

      paidThisMonth += s.payments
        .filter((p) => p.date >= monthStart && p.date <= monthEnd)
        .reduce((sum, p) => sum + p.amount, 0);
      if (s.priceChange) {
        const { from, to, date } = s.priceChange;
        alert('price_change', date, to, from);
      }
      if (s.state === 'late' || s.state === 'stopped') {
        alert('late', s.dueDate, s.expected);
      }
      // One that stopped is no longer counted on, only reported.
      if (s.state === 'stopped') continue;

      activeCount++;
      monthly += monthlyCost(s.expected, row.cadence);
      dueThisMonth += s.dueBetween(monthStart, monthEnd).length * s.expected;
      if (s.nextDate <= addDays(today, DUE_SOON_DAYS)) {
        alert('due_soon', s.nextDate, s.expected);
      }
      if (!next || s.nextDate < next.date) {
        next = {
          id: row.id,
          name: row.name,
          amount: s.expected,
          date: s.nextDate,
        };
      }
    }

    return {
      activeCount,
      monthlyCost: round2(monthly),
      dueThisMonth: round2(dueThisMonth),
      paidThisMonth: round2(paidThisMonth),
      lateCount: alerts.filter((a) => a.kind === 'late').length,
      next: next && { ...next, date: isoDay(next.date) },
      alerts,
    };
  }

  /** What there is to pay and what was paid, for the goals that follow one. */
  async getBills(profileId: string, now = new Date()) {
    const { today, rows, states, ledger } = await this.load(profileId, now);
    const usual = this.usualMonth(ledger, today);
    return rows
      .filter((row) => row.status !== 'DISMISSED')
      .map((row) => {
        const s = states.get(row.id)!;
        return {
          id: row.id,
          name: row.name,
          amount: s.expected,
          due: isoDay(s.dueDate),
          over: row.status === 'ENDED' || s.state === 'stopped',
          seldom: SELDOM.includes(row.cadence),
          large: s.expected >= usual * LARGE,
          early: earlyDays(row.cadence),
          every: everyMonths(row.cadence),
          // Newest first; what a pending one comes to can still change
          payments: s.payments
            .filter((p) => !p.pending)
            .map((p) => ({
              id: p.id,
              day: isoDay(p.date),
              amount: p.amount,
              description: p.description,
            }))
            .reverse(),
        };
      });
  }

  /** What goes out in the middle one of the last twelve complete months. */
  private usualMonth(ledger: LedgerRow[], today: Date) {
    const month = (d: Date) => isoDay(d).slice(0, 7);
    const months = new Map<string, number>();
    for (const row of ledger) {
      const key = month(row.date);
      if (key < month(today) && key >= month(addMonths(today, -12))) {
        months.set(key, (months.get(key) ?? 0) + row.amount);
      }
    }
    return months.size ? median([...months.values()]) : 0;
  }

  /** The totals and alerts alone, for the Home Assistant summary. */
  async getSummary(profileId: string, now = new Date()) {
    return this.summarise(await this.load(profileId, now));
  }

  /**
   * Payments as calendar entries from `from` to `to`, both included: the ones
   * made on the day they were charged, the ones to come on their due date.
   */
  async getCalendar(
    profileId: string,
    from: string,
    to: string,
    now = new Date(),
  ) {
    const start = parseDay(from);
    const end = parseDay(to);
    if (end < start || end > addMonths(start, 24)) {
      throw new BadRequestException('Ask for at most two years');
    }
    const { rows, states } = await this.load(profileId, now);
    return rows
      .filter((r) => r.status === 'ACTIVE')
      .flatMap((r) => {
        const s = states.get(r.id)!;
        const entry = (date: Date, amount: number, paid: boolean) => ({
          id: r.id,
          name: r.name,
          date: isoDay(date),
          amount,
          paid,
        });
        return [
          ...s.payments
            .filter((p) => p.date >= start && p.date <= end)
            .map((p) => entry(p.date, p.amount, true)),
          ...(s.state === 'stopped' ? [] : s.dueBetween(start, end)).map((d) =>
            entry(d, s.expected, false),
          ),
        ];
      })
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  // ---- Changing ----

  private toCreate(
    dto: CreateRecurringDto,
    profileId: string,
  ): Prisma.RecurringPaymentUncheckedCreateInput {
    const matchIban = normalizeIban(dto.matchIban ?? undefined);
    const matchText =
      normalizePayee(dto.matchText ?? '') ||
      (matchIban ? null : normalizePayee(dto.name)) ||
      null;
    if (!matchText && !matchIban) {
      throw new BadRequestException(
        'Say which words the description of its transactions contains',
      );
    }
    return {
      profileId,
      name: dto.name.trim(),
      cadence: dto.cadence,
      amount: dto.amount,
      amountVaries: dto.amountVaries ?? false,
      anchorDate: parseDay(dto.anchorDate),
      matchText,
      matchIban,
    };
  }

  async create(dto: CreateRecurringDto, profileId: string, now = new Date()) {
    const row = await this.prisma.recurringPayment.create({
      data: this.toCreate(dto, profileId),
    });
    await this.rememberSeenPrice(row.id, profileId, now);
    return this.getOne(row.id, profileId, now);
  }

  /** Turns a suggestion down for good. */
  async dismiss(dto: CreateRecurringDto, profileId: string) {
    const { id } = await this.prisma.recurringPayment.create({
      data: { ...this.toCreate(dto, profileId), status: 'DISMISSED' },
    });
    return { id };
  }

  async update(
    id: string,
    dto: UpdateRecurringDto,
    profileId: string,
    now = new Date(),
  ) {
    const row = await this.findOwned(id, profileId);
    const data: Prisma.RecurringPaymentUpdateInput = {
      name: dto.name?.trim(),
      cadence: dto.cadence,
      amount: dto.amount,
      amountVaries: dto.amountVaries,
      anchorDate: dto.anchorDate ? parseDay(dto.anchorDate) : undefined,
    };
    if (dto.matchText !== undefined) {
      const matchText = normalizePayee(dto.matchText);
      if (!matchText && !row.matchIban) {
        throw new BadRequestException(
          'Say which words the description of its transactions contains',
        );
      }
      data.matchText = matchText || null;
    }
    if (dto.status === 'ENDED' && row.status !== 'ENDED') {
      data.status = 'ENDED';
      data.endedAt = now;
    } else if (dto.status === 'ACTIVE' && row.status !== 'ACTIVE') {
      data.status = 'ACTIVE';
      data.endedAt = null;
      // Nothing was owed while it was over.
      data.skippedUntil = addDays(utcDay(now), -1);
    } else if (dto.status === 'ENDED') {
      // Ended once more, after a charge that has been dealt with.
      data.endedAt = now;
    }
    await this.prisma.recurringPayment.update({ where: { id }, data });
    if (dto.amount !== undefined) {
      await this.rememberSeenPrice(id, profileId, now);
    }
    return this.getOne(id, profileId, now);
  }

  /** The payment it is waiting for will not come: move on to the next one. */
  async skip(id: string, profileId: string, now = new Date()) {
    await this.findOwned(id, profileId);
    const { states } = await this.load(profileId, now);
    const { state, dueDate, dueBetween } = states.get(id)!;
    // Several can be missing; all of them are settled at once.
    const overdue =
      state === 'upcoming'
        ? [dueDate]
        : dueBetween(new Date(0), addDays(utcDay(now), -1));
    await this.prisma.recurringPayment.update({
      where: { id },
      data: { skippedUntil: overdue[overdue.length - 1] ?? dueDate },
    });
    return this.getOne(id, profileId, now);
  }

  async remove(id: string, profileId: string) {
    await this.findOwned(id, profileId);
    await this.prisma.recurringPayment.delete({ where: { id } });
    return { id };
  }

  private async getOne(id: string, profileId: string, now: Date) {
    const [{ rows, states }, categories] = await Promise.all([
      this.load(profileId, now),
      this.loadCategories(profileId),
    ]);
    return this.toView(
      rows.find((r) => r.id === id)!,
      states.get(id)!,
      categories,
    );
  }

  /**
   * The user has just set the price knowing the payments made so far, so only
   * a later one can say it changed.
   */
  private async rememberSeenPrice(id: string, profileId: string, now: Date) {
    const { states } = await this.load(profileId, now);
    const settled = states.get(id)!.payments.filter((p) => !p.pending);
    await this.prisma.recurringPayment.update({
      where: { id },
      data: { amountKnownOn: settled[settled.length - 1]?.date ?? null },
    });
  }

  private async findOwned(id: string, profileId: string) {
    const row = await this.prisma.recurringPayment.findFirst({
      where: { id, profileId },
    });
    if (!row) throw new NotFoundException('Recurring payment not found');
    return row;
  }
}
