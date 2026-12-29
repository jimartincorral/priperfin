/**
 * Payments that can be booked into something kept outside the accounts: an
 * investment or a loan. Shared by InvestmentsService and LoansService.
 */
import { BadRequestException } from '@nestjs/common';
import { Prisma } from '../generated/client';
import { PrismaService } from '../prisma/prisma.service';
import { addDays, type Day } from '../monthly-balances/ledger';

/** How many payments the picker lists at most. */
const LISTED = 50;

export const dayOf = (date: Date): Day => date.toISOString().slice(0, 10);

/** Refuses what is no date, and a day that has not come unless it `mayBe`. */
export function checkDay(day: Day, mayBeAhead = false) {
  const date = new Date(`${day}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || dayOf(date) !== day) {
    throw new BadRequestException(`${day} is not a date`);
  }
  // A day of slack for those ahead of UTC.
  if (!mayBeAhead && day > addDays(dayOf(new Date()), 1)) {
    throw new BadRequestException('That day has not come yet');
  }
}

/** All or none: half of what was asked for is worse than an answer. */
export function allOrNone(count: number, asked: number) {
  if (count !== asked) {
    throw new BadRequestException(
      'One of these payments is already used elsewhere. Load the page again.',
    );
  }
}

const PAYMENT_SELECT = {
  id: true,
  date: true,
  amount: true,
  description: true,
  notes: true,
  merchant: true,
  account: { select: { id: true, name: true } },
} satisfies Prisma.TransactionSelect;

export type PaymentRow = Prisma.TransactionGetPayload<{
  select: typeof PAYMENT_SELECT;
}>;

/** Transactions that are not booked anywhere yet. */
export const free = (profileId: string) =>
  ({
    profileId,
    investmentId: null,
    loanId: null,
    // One leg of a transfer between two accounts is accounted for already
    transferId: null,
    // What is not explained of a withdrawal is no payment to anyone
    cashKey: null,
    // A pending amount can still change
    pending: false,
    splits: { none: {} },
  }) satisfies Prisma.TransactionWhereInput;

export const freePayments = (
  prisma: PrismaService,
  profileId: string,
  where: Prisma.TransactionWhereInput = {},
): Promise<PaymentRow[]> =>
  prisma.transaction.findMany({
    where: { ...free(profileId), ...where },
    orderBy: { date: 'desc' },
    select: PAYMENT_SELECT,
  });

export const paymentOf = (
  t: Pick<PaymentRow, 'id' | 'date' | 'amount' | 'description' | 'account'>,
) => ({
  id: t.id,
  day: dayOf(t.date),
  amount: t.amount.toNumber(),
  description: t.description,
  accountName: t.account?.name ?? null,
});

export const textOf = (t: PaymentRow) =>
  [t.description, t.merchant, t.notes].filter(Boolean).join(' ');

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** Those with every word looked for in their text or amount. */
export function searchIn(payments: PaymentRow[], search = '') {
  const wanted = plain(search).split(/\s+/).filter(Boolean);
  return payments
    .filter((t) => {
      const text = `${plain(textOf(t))} ${Math.abs(t.amount.toNumber()).toFixed(2)}`;
      return wanted.every((w) => text.includes(w.replace(',', '.')));
    })
    .slice(0, LISTED)
    .map(paymentOf);
}
