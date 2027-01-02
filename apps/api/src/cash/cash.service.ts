import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { AccountType, Prisma } from '../generated/client';
import { PrismaService } from '../prisma/prisma.service';
import { fromCents, toCents, type Day } from '../monthly-balances/ledger';
import {
  allOrNone,
  checkDay,
  dayOf,
  free,
  freePayments,
  searchIn,
} from '../investments/payments';
import { runWallet } from './cash-engine';
import { dateOf, keepRows, type KeptRow } from './cash-rows';
import { habits, whereItWent } from './cash-habits';
import { Withdrawals } from './withdrawals';
import type {
  CountDto,
  CreateWalletDto,
  SpentDto,
  SpentOnDayDto,
  WalletDto,
} from './cash.dto';
import { forLog } from '../log-error';

type Db = PrismaService | Prisma.TransactionClient;

/** Withdrawals older than this are not looked for. */
const LOOK_BACK_MONTHS = 24;
/** Withdrawals in a year from which on a wallet is suggested. */
const WORTH_IT = 3;
/** What the screen shows of what was entered. */
const ENTRIES = 40;

const LEG = {
  id: true,
  transferId: true,
  description: true,
  categoryId: true,
  costObjectId: true,
  assetId: true,
  assetLeftOut: true,
  exceptional: true,
  account: { select: { id: true, name: true } },
} satisfies Prisma.TransactionSelect;

const ROW = {
  id: true,
  date: true,
  amount: true,
  description: true,
  createdAt: true,
  categoryId: true,
  isTransfer: true,
  transferId: true,
  cashKey: true,
  cashLot: true,
  splits: { select: { amount: true, categoryId: true } },
} satisfies Prisma.TransactionSelect;

const CANDIDATE = {
  id: true,
  date: true,
  amount: true,
  description: true,
  accountId: true,
  merchantCategoryCode: true,
  account: { select: { name: true, walletId: true, isWallet: true } },
} satisfies Prisma.TransactionSelect;

/** Counts as spending where it is, so it can go into a wallet. */
const withdrawable = (profileId: string) =>
  ({
    ...free(profileId),
    isTransfer: false,
    accountId: { not: null },
    account: { isWallet: false },
  }) satisfies Prisma.TransactionWhereInput;

const monthsBefore = (now: Date, months: number) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months, 1));

/**
 * Wallets: an account per person whose cash it is. A withdrawal is a transfer
 * into one, and what is not explained of it is kept there as an ordinary
 * expense of the same day and category, so no total changes and no report has
 * to know about cash. `settle` keeps those rows right whenever anything in a
 * wallet changes.
 */
@Injectable()
export class CashService implements OnApplicationBootstrap {
  private readonly logger = new Logger(CashService.name);

  constructor(private prisma: PrismaService) {}

  async onApplicationBootstrap() {
    await this.settleAll();
  }

  private wallets = (db: Db, profileId?: string) =>
    db.account.findMany({
      where: { isWallet: true, ...(profileId ? { profileId } : {}) },
      include: {
        cashCounts: { orderBy: { day: 'asc' } },
        feeds: { select: { id: true } },
      },
      orderBy: { createdAt: 'asc' },
    });

  private async wallet(id: string, profileId: string, db: Db = this.prisma) {
    const wallet = (await this.wallets(db, profileId)).find((w) => w.id === id);
    if (!wallet) throw new NotFoundException('Wallet not found');
    return wallet;
  }

  /** What is in a wallet, and what of it is not explained. */
  private async read(
    db: Db,
    wallet: Awaited<ReturnType<CashService['wallet']>>,
  ) {
    const [rows, legs] = await Promise.all([
      db.transaction.findMany({
        where: { accountId: wallet.id },
        select: ROW,
        orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
      }),
      db.transaction.findMany({
        where: { transferAccountId: wallet.id, accountId: { not: wallet.id } },
        select: LEG,
      }),
    ]);
    const own = rows.filter((r) => !r.cashKey);
    const state = runWallet(
      own.map((r) => ({
        id: r.id,
        day: dayOf(r.date),
        cents: toCents(r.amount.toNumber()),
        at: r.createdAt.getTime(),
        lot: r.cashLot,
      })),
      wallet.cashCounts.map((c) => ({
        id: c.id,
        day: c.day,
        cents: toCents(c.amount.toNumber()),
        at: c.countedAt.getTime(),
      })),
    );
    const other = new Map(legs.map((leg) => [leg.transferId, leg]));
    return { rows, own, state, other };
  }

  /**
   * Makes what PriPerFin keeps in the wallets agree with what is in them. To
   * be called after anything in the profile that can touch one: harmless and
   * quick when nothing did, or when there is no wallet.
   */
  async settle(profileId: string, db: Db = this.prisma) {
    for (const wallet of await this.wallets(db, profileId)) {
      const { rows, own, state, other } = await this.read(db, wallet);
      const cameIn = new Map(
        own
          .filter((r) => r.amount.toNumber() > 0)
          .map((r) => {
            const leg = r.transferId ? other.get(r.transferId) : undefined;
            const { date, description } = r;
            return [r.id, { date, description, source: leg }] as const;
          }),
      );
      const { add, change, remove, sources } = keepRows(
        state,
        rows
          .filter((r) => r.cashKey)
          .map((r): KeptRow => ({
            ...r,
            cashKey: r.cashKey!,
            amount: r.amount.toNumber(),
          })),
        cameIn,
        wallet.cashCategoryId,
      );
      if (remove.length) {
        await db.transaction.deleteMany({ where: { id: { in: remove } } });
      }
      for (const { id, data } of change) {
        await db.transaction.update({ where: { id }, data });
      }
      for (const { id, categoryId } of sources) {
        await db.transaction.update({ where: { id }, data: { categoryId } });
      }
      if (add.length) {
        await db.transaction.createMany({
          data: add.map((row) => ({
            ...row,
            profileId,
            accountId: wallet.id,
            // To itself: neither income nor money from outside.
            transferAccountId: row.isTransfer ? wallet.id : null,
          })),
        });
      }
    }
  }

  /** At the start, and after a backup was restored. Never keeps it from it. */
  async settleAll(profileId?: string) {
    try {
      const profiles = new Set(
        (await this.wallets(this.prisma, profileId)).map((w) => w.profileId),
      );
      for (const id of profiles) await this.settle(id);
    } catch (error) {
      this.logger.error(
        `Could not work out the wallets again: ${forLog(error)}`,
      );
    }
  }

  /**
   * Withdrawals that arrived go into the wallet of their account by
   * themselves: the user said so when they made it. Runs after transactions
   * arrive, and never makes that fail.
   */
  async follow(profileId: string, now = new Date()): Promise<number> {
    try {
      const wallets = await this.wallets(this.prisma, profileId);
      if (!wallets.length) return 0;
      const { sure } = await this.lookFor(profileId, now);
      return await this.change(async (db) => {
        let count = 0;
        for (const wallet of wallets) {
          const ids = sure
            .filter(
              (t) =>
                t.account?.walletId === wallet.id &&
                dayOf(t.date) >= (wallet.walletFrom ?? ''),
            )
            .map((t) => t.id);
          count += await this.book(db, ids, wallet.id, profileId);
        }
        await this.settle(profileId, db);
        return count;
      });
    } catch (error) {
      this.logger.error(
        `Could not put new withdrawals in the wallets: ${forLog(error)}`,
      );
      return 0;
    }
  }

  private change<T>(work: (db: Prisma.TransactionClient) => Promise<T>) {
    return this.prisma.$transaction(work, { timeout: 60_000 });
  }

  private async lookFor(profileId: string, now: Date) {
    const since = { date: { gte: monthsBefore(now, LOOK_BACK_MONTHS) } };
    const text = { accountId: true, description: true } as const;
    const [open, inWallets, leftOut] = await Promise.all([
      this.prisma.transaction.findMany({
        where: {
          ...withdrawable(profileId),
          ...since,
          amount: { lt: 0 },
          cashLeftOut: false,
        },
        select: CANDIDATE,
        orderBy: { date: 'desc' },
      }),
      this.prisma.transaction.findMany({
        where: {
          profileId,
          ...since,
          amount: { lt: 0 },
          account: { isWallet: false },
          transferAccount: { isWallet: true },
        },
        select: text,
      }),
      this.prisma.transaction.findMany({
        where: { profileId, ...since, cashLeftOut: true },
        select: text,
      }),
    ]);
    return new Withdrawals(
      open.map((t) => ({ ...t, amount: t.amount.toNumber() })),
      inWallets,
      leftOut,
    );
  }

  /** Makes each a transfer into the wallet, or out of it for a deposit. */
  private async book(
    db: Db,
    ids: string[],
    walletId: string,
    profileId: string,
  ): Promise<number> {
    if (!ids.length) return 0;
    const payments = await db.transaction.findMany({
      where: { ...withdrawable(profileId), id: { in: ids } },
      select: {
        id: true,
        date: true,
        amount: true,
        description: true,
        accountId: true,
      },
    });
    const legs = payments.map((t) => ({
      ...t,
      transferId: crypto.randomUUID(),
    }));
    for (const { id, transferId } of legs) {
      await db.transaction.update({
        where: { id },
        // Its category stays: it is what the unexplained part is booked in,
        // and what it has again when it is taken out.
        data: {
          isTransfer: true,
          transferId,
          transferAccountId: walletId,
          cashLeftOut: false,
        },
      });
    }
    await db.transaction.createMany({
      data: legs.map(
        ({ date, amount, description, accountId, transferId }) => ({
          date,
          amount: amount.negated(),
          description,
          accountId: walletId,
          profileId,
          isTransfer: true,
          transferId,
          transferAccountId: accountId,
        }),
      ),
    });
    return legs.length;
  }

  async overview(profileId: string, now = new Date()) {
    const [wallets, accounts, { found }] = await Promise.all([
      this.wallets(this.prisma, profileId),
      this.prisma.account.findMany({
        where: { profileId, isWallet: false },
        select: { id: true, name: true, walletId: true },
        orderBy: { name: 'asc' },
      }),
      this.lookFor(profileId, now),
    ]);
    const from = new Map(wallets.map((w) => [w.id, w.walletFrom ?? '']));
    return {
      wallets: await Promise.all(wallets.map((w) => this.view(w, now))),
      accounts,
      /** Withdrawals in no wallet, by the account they left. */
      found: accounts.flatMap(({ id, name, walletId }) => {
        const start = (walletId && from.get(walletId)) || '';
        const list = found.filter(
          (t) => t.accountId === id && dayOf(t.date) >= start,
        );
        return list.length
          ? [
              {
                accountId: id,
                accountName: name,
                withdrawals: list.map((t) => ({
                  id: t.id,
                  day: dayOf(t.date),
                  amount: -t.amount,
                  description: t.description,
                })),
              },
            ]
          : [];
      }),
    };
  }

  /** What was taken out in a year, while there is no wallet it goes into. */
  async noWallet(profileId: string, now = new Date()) {
    const wallets = await this.prisma.account.count({
      where: { profileId, isWallet: true },
    });
    if (wallets) return null;
    const since = monthsBefore(now, 11);
    const { found } = await this.lookFor(profileId, now);
    const list = found.filter((t) => t.date >= since);
    if (list.length < WORTH_IT) return null;
    return {
      withdrawals: list.length,
      amount: fromCents(-list.reduce((sum, t) => sum + toCents(t.amount), 0)),
      since: dayOf(since),
    };
  }

  private async view(
    wallet: Awaited<ReturnType<CashService['wallet']>>,
    now: Date,
  ) {
    const { own, rows, state, other } = await this.read(this.prisma, wallet);
    const byId = new Map(own.map((r) => [r.id, r]));
    const since = dayOf(monthsBefore(now, 11));
    const entries = own
      .filter((r) => !r.isTransfer && r.amount.toNumber() < 0)
      .map((r) => ({
        id: r.id,
        day: dayOf(r.date),
        amount: -r.amount.toNumber(),
        description: r.description,
        categoryId: r.categoryId,
        lot: r.cashLot,
        at: r.createdAt.getTime(),
        splits: r.splits.map((s) => ({
          amount: -s.amount.toNumber(),
          categoryId: s.categoryId,
        })),
      }))
      .sort((a, b) => b.at - a.at);
    const last = wallet.cashCounts.at(-1);
    return {
      id: wallet.id,
      name: wallet.name,
      categoryId: wallet.cashCategoryId,
      from: wallet.walletFrom,
      accountIds: wallet.feeds.map((f) => f.id),
      /** What the last count found, less what was paid from it since. */
      held: fromCents(state.held),
      count: last ? { day: last.day, amount: last.amount.toNumber() } : null,
      /** What is not explained yet, newest first. */
      lots: state.lots
        .filter((l) => l.left > 0)
        .reverse()
        .map((l) => {
          const row = byId.get(l.id);
          const leg = row?.transferId ? other.get(row.transferId) : undefined;
          return {
            id: l.id,
            kind: l.counted ? 'COUNT' : leg ? 'WITHDRAWAL' : 'RECEIVED',
            day: l.day,
            amount: fromCents(l.cents),
            left: fromCents(l.left),
            description: row?.description ?? null,
            /** The bank's side of it, to take it out again by. */
            transactionId: leg?.id ?? null,
            accountName: leg?.account?.name ?? null,
          };
        }),
      entries: [...entries]
        .sort((a, b) => b.day.localeCompare(a.day) || b.at - a.at)
        .slice(0, ENTRIES)
        .map(({ at: _at, splits, ...e }) => ({
          ...e,
          divided: splits.length > 0,
        })),
      ...habits(entries, now),
      since,
      went: whereItWent(
        entries,
        rows
          .filter((r) => r.cashKey && !r.isTransfer)
          .map((r) => ({ day: dayOf(r.date), amount: -r.amount.toNumber() })),
        since,
      ),
    };
  }

  private async checkAccounts(accountIds: string[], profileId: string) {
    const ids = [...new Set(accountIds)];
    const count = await this.prisma.account.count({
      where: { id: { in: ids }, profileId, isWallet: false },
    });
    if (count !== ids.length) {
      throw new NotFoundException('Account not found or access denied');
    }
    return ids;
  }

  private async checkCategories(
    ids: (string | null | undefined)[],
    profileId: string,
  ) {
    const wanted = [...new Set(ids.filter((id): id is string => !!id))];
    const found = await this.prisma.category.findMany({
      where: { id: { in: wanted }, profileId },
      select: { id: true, name: true },
    });
    if (found.length !== wanted.length) {
      throw new BadRequestException('Category not found');
    }
    return new Map(found.map((c) => [c.id, c.name]));
  }

  async create(dto: CreateWalletDto, profileId: string, now = new Date()) {
    checkDay(dto.from);
    const accountIds = await this.checkAccounts(dto.accountIds, profileId);
    await this.checkCategories([dto.categoryId], profileId);
    const { id } = await this.change(async (db) => {
      const wallet = await db.account.create({
        data: {
          name: dto.name.trim(),
          type: AccountType.DEBIT,
          profileId,
          isWallet: true,
          walletFrom: dto.from,
          cashCategoryId: dto.categoryId || null,
        },
      });
      await db.account.updateMany({
        where: { id: { in: accountIds }, profileId },
        data: { walletId: wallet.id },
      });
      return wallet;
    });
    const added = await this.follow(profileId, now);
    return { id, added };
  }

  async update(
    id: string,
    dto: WalletDto,
    profileId: string,
    now = new Date(),
  ) {
    const wallet = await this.wallet(id, profileId);
    const accountIds = await this.checkAccounts(dto.accountIds, profileId);
    await this.checkCategories([dto.categoryId], profileId);
    const categoryId = dto.categoryId || null;
    await this.change(async (db) => {
      await db.account.update({
        where: { id },
        data: { name: dto.name.trim(), cashCategoryId: categoryId },
      });
      await db.account.updateMany({
        where: { walletId: id, id: { notIn: accountIds } },
        data: { walletId: null },
      });
      await db.account.updateMany({
        where: { id: { in: accountIds }, profileId },
        data: { walletId: id },
      });
      // What has its category only from the wallet gets the new one.
      if (categoryId !== wallet.cashCategoryId) {
        const { own, other } = await this.read(db, wallet);
        const without = [
          ...own.filter(
            (r) => !(r.transferId && other.get(r.transferId)?.categoryId),
          ),
          ...wallet.cashCounts,
        ];
        await db.transaction.updateMany({
          where: {
            accountId: id,
            cashKey: { in: without.map((r) => `left:${r.id}`) },
            categoryId: wallet.cashCategoryId,
          },
          data: { categoryId },
        });
      }
    });
    return { id, added: await this.follow(profileId, now) };
  }

  /**
   * As if it had never been there: the withdrawals count whole again, so what
   * the user said they went on has to go.
   */
  async remove(id: string, profileId: string) {
    await this.wallet(id, profileId);
    await this.change(async (db) => {
      await db.transaction.updateMany({
        where: { profileId, transferAccountId: id, accountId: { not: id } },
        data: { isTransfer: false, transferId: null, transferAccountId: null },
      });
      await db.transaction.deleteMany({ where: { profileId, accountId: id } });
      await db.account.delete({ where: { id } });
      await this.settle(profileId, db);
    });
    return { success: true };
  }

  private bookSpent(
    db: Db,
    walletId: string,
    profileId: string,
    parts: (SpentDto & { date: Date })[],
    categories: Map<string, string>,
    cashLot: string | null,
  ) {
    const entered = Date.now();
    return db.transaction.createMany({
      data: parts.map((p, i) => ({
        // Apart, so they are offered in the same order next time
        createdAt: new Date(entered + i),
        date: p.date,
        amount: new Prisma.Decimal(p.amount).negated(),
        description:
          p.description?.trim() ||
          (p.categoryId && categories.get(p.categoryId)) ||
          'Cash',
        categoryId: p.categoryId || null,
        accountId: walletId,
        profileId,
        cashLot,
      })),
    });
  }

  /** Something paid in cash. */
  async spend(id: string, dto: SpentOnDayDto, profileId: string) {
    checkDay(dto.day);
    await this.wallet(id, profileId);
    const categories = await this.checkCategories([dto.categoryId], profileId);
    await this.change(async (db) => {
      const part = { ...dto, date: dateOf(dto.day) };
      await this.bookSpent(db, id, profileId, [part], categories, null);
      await this.settle(profileId, db);
    });
    return { success: true };
  }

  /** Says what a withdrawal, or cash a count did not find, went on. */
  async explain(
    id: string,
    lotId: string,
    parts: SpentDto[],
    profileId: string,
  ) {
    const wallet = await this.wallet(id, profileId);
    const categories = await this.checkCategories(
      parts.map((p) => p.categoryId),
      profileId,
    );
    await this.change(async (db) => {
      const { own, state } = await this.read(db, wallet);
      const lot = state.lots.find((l) => l.id === lotId);
      const said = parts.reduce((sum, p) => sum + toCents(p.amount), 0);
      if (!lot || said > lot.left) {
        throw new BadRequestException(
          'There is not that much left to explain. Load the page again.',
        );
      }
      // On its day, so it stays in the month it counted in so far.
      const date = own.find((r) => r.id === lotId)?.date ?? dateOf(lot.day);
      await this.bookSpent(
        db,
        id,
        profileId,
        parts.map((p) => ({ ...p, date })),
        categories,
        lotId,
      );
      await this.settle(profileId, db);
    });
    return { success: true };
  }

  /** How much is in it at the end of a day. */
  async count(id: string, dto: CountDto, profileId: string, now = new Date()) {
    checkDay(dto.day);
    await this.wallet(id, profileId);
    await this.change(async (db) => {
      const { day, amount } = dto;
      await db.cashCount.upsert({
        where: { accountId_day: { accountId: id, day } },
        create: { accountId: id, day, amount, countedAt: now },
        update: { amount, countedAt: now },
      });
      await this.settle(profileId, db);
    });
    return { success: true };
  }

  async removeCount(id: string, day: Day, profileId: string) {
    await this.wallet(id, profileId);
    await this.change(async (db) => {
      const { count } = await db.cashCount.deleteMany({
        where: { accountId: id, day },
      });
      if (!count) throw new NotFoundException('Count not found');
      await this.settle(profileId, db);
    });
    return { success: true };
  }

  /** Payments that can be put into a wallet by hand, or out of it. */
  async search(profileId: string, search?: string) {
    return searchIn(
      await freePayments(this.prisma, profileId, withdrawable(profileId)),
      search,
    );
  }

  /** Puts these into the wallet, also from another one. */
  async put(id: string, transactionIds: string[], profileId: string) {
    await this.wallet(id, profileId);
    const ids = [...new Set(transactionIds)];
    await this.change(async (db) => {
      const elsewhere = await db.transaction.findMany({
        where: {
          id: { in: ids },
          profileId,
          transferId: { not: null },
          transferAccount: { isWallet: true },
          account: { isWallet: false },
        },
        select: { id: true, transferId: true },
      });
      for (const { id: bankSide, transferId } of elsewhere) {
        const leg = await db.transaction.findFirst({
          where: { transferId, profileId, id: { not: bankSide } },
          select: { id: true },
        });
        if (!leg) continue;
        await db.transaction.update({
          where: { id: bankSide },
          data: { transferAccountId: id },
        });
        // What it went on moves with it.
        await db.transaction.updateMany({
          where: { profileId, OR: [{ id: leg.id }, { cashLot: leg.id }] },
          data: { accountId: id },
        });
      }
      const moved = new Set(elsewhere.map((t) => t.id));
      const fresh = ids.filter((t) => !moved.has(t));
      const count = await this.book(db, fresh, id, profileId);
      allOrNone(count, fresh.length);
      await this.settle(profileId, db);
    });
    return { success: true };
  }

  /** They are no withdrawals: they count as they did, and stay out. */
  async takeOut(transactionIds: string[], profileId: string) {
    const ids = [...new Set(transactionIds)];
    await this.change(async (db) => {
      const rows = await db.transaction.findMany({
        where: { id: { in: ids }, profileId, account: { isWallet: false } },
        select: {
          id: true,
          transferId: true,
          transferAccount: { select: { isWallet: true } },
        },
      });
      allOrNone(rows.length, ids.length);
      const transfers = rows.filter((r) => r.transferAccount?.isWallet);
      const legs = await db.transaction.findMany({
        where: {
          profileId,
          transferId: { in: transfers.flatMap((r) => r.transferId ?? []) },
          account: { isWallet: true },
        },
        select: { id: true },
      });
      const legIds = legs.map((l) => l.id);
      await db.transaction.deleteMany({
        where: {
          profileId,
          OR: [{ id: { in: legIds } }, { cashLot: { in: legIds } }],
        },
      });
      await db.transaction.updateMany({
        where: { id: { in: transfers.map((r) => r.id) } },
        data: { isTransfer: false, transferId: null, transferAccountId: null },
      });
      await db.transaction.updateMany({
        where: { id: { in: ids } },
        data: { cashLeftOut: true },
      });
      await this.settle(profileId, db);
    });
    return { success: true };
  }
}
