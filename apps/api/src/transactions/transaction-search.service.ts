import { Injectable } from '@nestjs/common';
import { dayOf } from '../investments/payments';
import { SOURCE_SELECT, sourceOf } from '../payees/payee-names';
import { PayeesService } from '../payees/payees.service';
import { PrismaService } from '../prisma/prisma.service';
import { SearchTransactionsDto } from './search-transactions.dto';
import {
  search,
  type SearchCategory,
  type SearchResult,
} from './transaction-search';

const LISTED = 50;

/**
 * Searches all years at once. Matching happens here and not in the database,
 * because SQLite cannot leave accents out of a comparison.
 */
@Injectable()
export class TransactionSearchService {
  constructor(
    private prisma: PrismaService,
    private payees: PayeesService,
  ) {}

  async find(
    { q, year, limit = LISTED, exceptional }: SearchTransactionsDto,
    profileId: string,
  ): Promise<SearchResult> {
    if (!q.trim() && !exceptional) return search([], q, { limit });
    const [book, rows, parts, categories, accounts] = await Promise.all([
      this.payees.book(profileId),
      this.prisma.transaction.findMany({
        where: { profileId },
        select: {
          ...SOURCE_SELECT,
          id: true,
          date: true,
          amount: true,
          notes: true,
          merchant: true,
          categoryId: true,
          accountId: true,
          pending: true,
          isTransfer: true,
          investmentId: true,
          loanId: true,
          debtPart: true,
          exceptional: true,
        },
      }),
      this.prisma.transactionSplit.findMany({
        where: { parent: { profileId } },
        select: {
          parentId: true,
          amount: true,
          description: true,
          categoryId: true,
          exceptional: true,
        },
      }),
      this.prisma.category.findMany({
        where: { profileId },
        select: { id: true, name: true, icon: true, parentId: true },
      }),
      this.prisma.account.findMany({
        where: { profileId },
        select: { id: true, name: true },
      }),
    ]);

    const names = new Map(categories.map((c) => [c.id, c.name]));
    const categoryById = new Map<string, SearchCategory>(
      categories.map((c) => [
        c.id,
        {
          name: c.name,
          icon: c.icon ?? '',
          parentName: (c.parentId && names.get(c.parentId)) || null,
        },
      ]),
    );
    const categoryFor = (id: string | null) =>
      (id && categoryById.get(id)) || null;
    const accountNames = new Map(accounts.map((a) => [a.id, a.name]));
    const partsOf = new Map<string, typeof parts>();
    for (const part of parts) {
      const list = partsOf.get(part.parentId);
      if (list) list.push(part);
      else partsOf.set(part.parentId, [part]);
    }

    return search(
      rows.map((t) => ({
        id: t.id,
        day: dayOf(t.date),
        amount: t.amount.toNumber(),
        description: t.description,
        title: book.shown(sourceOf(t)).name,
        notes: t.notes,
        merchant: t.merchant,
        iban: t.counterpartyIban,
        category: categoryFor(t.categoryId),
        accountName: (t.accountId && accountNames.get(t.accountId)) || null,
        pending: t.pending,
        kind: t.loanId
          ? 'loan'
          : t.investmentId
            ? 'investment'
            : t.isTransfer
              ? 'transfer'
              : null,
        debtPart: t.debtPart?.toNumber() ?? null,
        exceptional: t.exceptional,
        parts: (partsOf.get(t.id) ?? []).map((p) => ({
          amount: p.amount.toNumber(),
          description: p.description,
          category: categoryFor(p.categoryId),
          exceptional: p.exceptional,
        })),
      })),
      q,
      { year, limit, exceptional },
    );
  }
}
