import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { TransactionsService } from '../transactions/transactions.service';
import {
  booksFor,
  Cause,
  CheckTransaction,
  compare,
  Comparison,
  correctedStart,
  explain,
  searchWindow,
} from './bank-check';
import { Day, toCents } from '../monthly-balances/ledger';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Consent that ends within a week is worth a word before it does. */
const EXPIRING_DAYS = 7;
const SIMILAR = 50;

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

export type SyncState = 'OK' | 'EXPIRING' | 'FAILED' | 'EXPIRED' | 'REVOKED';

export interface AccountCheck {
  accountId: string;
  accountName: string;
  accountType: string;
  bankName: string;
  sync: {
    state: SyncState;
    lastSyncedAt: Date | null;
    /** When it was last tried in vain. */
    failedAt: Date | null;
    /** What the bank answered, in its own words. */
    message: string | null;
    daysLeft: number;
  };
  balance: Comparison & {
    causes: Cause[];
    /** The days to look through when nothing explains it. */
    window: { from: Day; to: Day } | null;
  };
}

/**
 * Compares every bank-linked account with its bank, and says which ones no
 * longer sync. Worked out from the transactions on every request; the only
 * things stored are the bank's own figures and what the user chose to ignore.
 */
@Injectable()
export class BankCheckService {
  constructor(
    private prisma: PrismaService,
    private transactions: TransactionsService,
  ) {}

  async getAll(profileId: string, now = new Date()): Promise<AccountCheck[]> {
    return (await this.load(profileId, now)).map((a) => a.check);
  }

  /**
   * Corrects the starting balance that counts today, so that the account
   * agrees with its bank. `difference` is the one the user was shown: when it
   * is another by now, nothing changes.
   */
  async correctStart(accountId: string, profileId: string, difference: number) {
    const { account, books, check } = await this.shown(
      accountId,
      profileId,
      difference,
    );
    const start = books.ledger.startFor(check.balance.asOf!);
    const balance = correctedStart(
      start,
      check.balance.difference,
      account.type,
    );
    if (start.month) {
      await this.prisma.monthlyBalance.update({
        where: { month_accountId: { month: start.month, accountId } },
        data: { balance },
      });
    } else {
      await this.prisma.account.update({
        where: { id: accountId },
        data: { initialBalance: balance },
      });
    }
    return this.getAll(profileId);
  }

  /** Stops reporting this difference (or, with null, reports it again). */
  async ignore(
    accountId: string,
    profileId: string,
    difference: number | null,
  ) {
    if (difference !== null) await this.shown(accountId, profileId, difference);
    const { count } = await this.prisma.account.updateMany({
      where: { id: accountId, profileId },
      data: { ignoredBankDifference: difference },
    });
    if (!count) throw new NotFoundException('Account not found');
    return this.getAll(profileId);
  }

  private async shown(accountId: string, profileId: string, shown: number) {
    const found = (await this.load(profileId, new Date())).find(
      (a) => a.account.id === accountId,
    );
    if (!found) throw new NotFoundException('Account not found');
    const { state, difference } = found.check.balance;
    if (
      (state !== 'OFF' && state !== 'IGNORED') ||
      toCents(difference) !== toCents(shown)
    ) {
      throw new BadRequestException(
        'The difference with the bank has changed since it was shown',
      );
    }
    return found;
  }

  private async load(profileId: string, now: Date) {
    const accounts = await this.prisma.account.findMany({
      where: {
        profileId,
        bankAccountUid: { not: null },
        bankConnectionId: { not: null },
      },
      include: {
        bankConnection: true,
        bankBalances: true,
        monthlyBalances: true,
      },
      orderBy: { name: 'asc' },
    });
    if (!accounts.length) return [];

    const rows = await this.prisma.transaction.findMany({
      where: { profileId, accountId: { in: accounts.map((a) => a.id) } },
      select: {
        id: true,
        date: true,
        amount: true,
        description: true,
        pending: true,
        externalId: true,
        bankBookedOn: true,
        accountId: true,
      },
    });
    const byAccount = new Map<string, CheckTransaction[]>();
    for (const row of rows) {
      const list = byAccount.get(row.accountId!) ?? [];
      list.push(this.toCheck(row));
      byAccount.set(row.accountId!, list);
    }

    return Promise.all(
      accounts.map(async (account) => {
        const transactions = byAccount.get(account.id) ?? [];
        const initialBalance = account.initialBalance.toNumber();
        const monthly = account.monthlyBalances.map((m) => ({
          month: m.month,
          balance: m.balance.toNumber(),
        }));
        const books = booksFor(
          { type: account.type, initialBalance },
          monthly,
          transactions,
        );
        const comparison = compare(
          {
            type: account.type,
            ignored: account.ignoredBankDifference?.toNumber() ?? null,
            hasStart: initialBalance !== 0 || monthly.length > 0,
          },
          account.bankBalances.map((b) => ({
            day: b.day,
            asOf: b.asOf,
            amount: b.amount.toNumber(),
            booked: b.booked,
          })),
          books,
        );
        const causes =
          comparison.state === 'OFF'
            ? explain(
                comparison,
                account,
                books.ledger,
                transactions,
                await this.elsewhere(profileId, account.id, comparison),
                (a, b) =>
                  this.transactions.calculateDescriptionSimilarity(a, b) >=
                  SIMILAR,
              )
            : [];
        const check: AccountCheck = {
          accountId: account.id,
          accountName: account.name,
          accountType: account.type,
          bankName: account.bankConnection!.aspspName,
          sync: this.syncState(account, now),
          balance: { ...comparison, causes, window: searchWindow(comparison) },
        };
        return { account, books, check };
      }),
    );
  }

  /**
   * Transactions of exactly the missing amount recorded under no account or
   * one that is not synced. A synced account's came from its own bank.
   */
  private async elsewhere(
    profileId: string,
    accountId: string,
    comparison: Comparison,
  ) {
    const window = searchWindow(comparison);
    const rows = await this.prisma.transaction.findMany({
      where: {
        profileId,
        amount: {
          gt: comparison.difference - 0.005,
          lt: comparison.difference + 0.005,
        },
        ...(window
          ? {
              date: {
                gte: new Date(window.from),
                lt: new Date(Date.parse(window.to) + DAY_MS),
              },
            }
          : {}),
        OR: [
          { accountId: null },
          { account: { bankAccountUid: null, id: { not: accountId } } },
        ],
      },
      select: {
        id: true,
        date: true,
        amount: true,
        description: true,
        pending: true,
        externalId: true,
        bankBookedOn: true,
        account: { select: { name: true } },
      },
      orderBy: { date: 'desc' },
      take: 10,
    });
    return rows.map((row) => ({
      ...this.toCheck(row),
      accountName: row.account?.name ?? null,
    }));
  }

  private toCheck(row: {
    id: string;
    date: Date;
    amount: { toNumber(): number };
    description: string;
    pending: boolean;
    externalId: string | null;
    bankBookedOn: string | null;
  }): CheckTransaction {
    return {
      id: row.id,
      day: isoDay(row.date),
      amount: row.amount.toNumber(),
      description: row.description,
      pending: row.pending,
      bookedOn: row.bankBookedOn,
      byHand: row.externalId === null,
    };
  }

  private syncState(
    account: {
      lastSyncedAt: Date | null;
      syncProblem: string | null;
      syncProblemAt: Date | null;
      syncProblemText: string | null;
      bankConnection: { validUntil: Date } | null;
    },
    now: Date,
  ): AccountCheck['sync'] {
    const left = account.bankConnection!.validUntil.getTime() - now.getTime();
    const daysLeft = Math.max(0, Math.ceil(left / DAY_MS));
    let state: SyncState = 'OK';
    if (left <= 0) {
      state = account.syncProblem === 'REVOKED' ? 'REVOKED' : 'EXPIRED';
    } else if (account.syncProblem === 'ERROR') {
      state = 'FAILED';
    } else if (daysLeft <= EXPIRING_DAYS) {
      state = 'EXPIRING';
    }
    return {
      state,
      lastSyncedAt: account.lastSyncedAt,
      failedAt: account.syncProblemAt,
      message: state === 'FAILED' ? account.syncProblemText : null,
      daysLeft,
    };
  }
}
