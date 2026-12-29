import { Injectable } from '@nestjs/common';
import { dayOf } from '../investments/payments';
import { type Day, fromCents, toCents } from '../monthly-balances/ledger';
import type { GetReportsDto } from '../reports/dto/get-reports.dto';
import { ReportsService } from '../reports/reports.service';
import { plainText, sourceOf } from './payee-names';
import { payeeFigures, PayeeFigures } from './payee-figures';
import { PayeePayment, PayeesService, PayeeView } from './payees.service';

const LISTED = 100;
const PAYMENTS = 500;
const TEXTS = 10;

export interface PayeeSpending {
  /** Everything spent in the period, also where it says no name. */
  total: number;
  /** How many places there are. */
  count: number;
  items: {
    id: string | null;
    key: string;
    name: string;
    amount: number;
    payments: number;
  }[];
}

export interface PayeeDetails extends PayeeFigures {
  /** The name the user gave, or null. */
  payee: PayeeView | null;
  key: string;
  name: string;
  /** How the bank writes it, the most used first. */
  texts: { description: string; payments: number }[];
  payments: {
    id: string;
    day: Day;
    amount: number;
    description: string;
    notes: string | null;
    categoryId: string | null;
    split: boolean;
    accountName: string | null;
    pending: boolean;
  }[];
}

/** What the reports leave out of a payment. */
function notSpendingIn(t: PayeePayment): number {
  const amount = t.amount.toNumber();
  if (amount >= 0) return 0;
  if (t.loanId) return -(t.debtPart?.toNumber() ?? 0);
  return t.isTransfer ? -amount : 0;
}

@Injectable()
export class PayeeFiguresService {
  constructor(
    private payees: PayeesService,
    private reports: ReportsService,
  ) {}

  /** Where the most was spent, by the rules of the reports. */
  async spending(
    query: GetReportsDto,
    profileId: string,
  ): Promise<PayeeSpending> {
    const [book, { divisor, lines }] = await Promise.all([
      this.payees.book(profileId),
      this.reports.getSpendingLines(query, profileId),
    ]);
    const places = new Map<string, PayeeSpending['items'][number]>();
    let total = 0;
    for (const line of lines) {
      const cents = toCents(line.spent);
      total += cents;
      const { id, key, name } = book.shown(sourceOf(line));
      // Cash nobody explained was not paid to anyone in particular
      if (!id && !key) continue;
      const at = id ?? `key:${key}`;
      const place = places.get(at) ?? { id, key, name, amount: 0, payments: 0 };
      place.amount += cents;
      if (cents > 0) place.payments++;
      places.set(at, place);
    }
    const perMonth = (cents: number) =>
      fromCents(Math.round(cents / Math.max(1, divisor)));
    const items = [...places.values()]
      .filter((p) => p.amount > 0)
      .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
    return {
      total: perMonth(Math.max(0, total)),
      count: items.length,
      items: items
        .slice(0, LISTED)
        .map((p) => ({ ...p, amount: perMonth(p.amount) })),
    };
  }

  /** One of them, in every year. */
  async details(
    wanted: { id?: string; key?: string },
    profileId: string,
    today = dayOf(new Date()),
  ): Promise<PayeeDetails> {
    const { book, payee, rows } = await this.payees.transactions(
      wanted,
      profileId,
    );
    const texts = new Map<string, number>();
    for (const { description } of rows) {
      texts.set(description, (texts.get(description) ?? 0) + 1);
    }
    const name =
      payee?.name ?? (rows[0] ? book.shown(sourceOf(rows[0])).name : '');
    return {
      payee: payee && {
        id: payee.id,
        name: payee.name,
        words: payee.words,
        ibans: payee.ibans,
        categoryId: payee.category?.id ?? null,
      },
      key: wanted.key ?? plainText(name),
      name,
      ...payeeFigures(
        rows.map((t) => ({
          day: dayOf(t.date),
          amount: t.amount.toNumber(),
          notSpending: notSpendingIn(t),
          parts: (t.splits.length ? t.splits : [t]).map((p) => ({
            amount: p.amount.toNumber(),
            categoryId: p.categoryId,
          })),
        })),
        today,
      ),
      texts: [...texts]
        .sort((a, b) => b[1] - a[1])
        .slice(0, TEXTS)
        .map(([description, payments]) => ({ description, payments })),
      payments: rows.slice(0, PAYMENTS).map((t) => ({
        id: t.id,
        day: dayOf(t.date),
        amount: t.amount.toNumber(),
        description: t.description,
        notes: t.notes,
        categoryId: t.categoryId,
        split: t.splits.length > 0,
        accountName: t.account?.name ?? null,
        pending: t.pending,
      })),
    };
  }
}
