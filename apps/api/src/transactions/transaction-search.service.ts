import { Injectable } from '@nestjs/common';
import { dayOf } from '../investments/payments';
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
  constructor(private prisma: PrismaService) {}

  async find(
    { q, year, limit = LISTED }: SearchTransactionsDto,
    profileId: string,
  ): Promise<SearchResult> {
    if (!q.trim()) return search([], q, { limit });
    const [rows, parts, categories, accounts] = await Promise.all([
      this.prisma.transaction.findMany({
        where: { profileId },
        select: {
          id: true,
          date: true,
          amount: true,
          description: true,
          notes: true,
          merchant: true,
          counterpartyIban: true,
          categoryId: true,
          accountId: true,
          pending: true,
          isTransfer: true,
          investmentId: true,
          loanId: true,
          debtPart: true,
        },
      }),
      this.prisma.transactionSplit.findMany({
        where: { parent: { profileId } },
        select: {
          parentId: true,
          amount: true,
          description: true,
          categoryId: true,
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
        parts: (partsOf.get(t.id) ?? []).map((p) => ({
          amount: p.amount.toNumber(),
          description: p.description,
          category: categoryFor(p.categoryId),
        })),
      })),
      q,
      { year, limit },
    );
  }
}
