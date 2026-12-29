/**
 * Savings goals for something that has to be paid: the larger last payment of
 * a loan, or a bill that comes once or twice a year. Pure;
 * GoalPaymentsService loads what it needs and stores what the user answers.
 */
import { addDays, type Day } from '../monthly-balances/ledger';

export interface Payment {
  id: string;
  day: Day;
  /** As a positive figure. */
  amount: number;
  description: string;
}

/** What a goal can save for. */
export interface Payable {
  kind: 'loan' | 'bill';
  id: string;
  name: string;
  amount: number;
  due: Day;
  /** Nothing more is to be paid: it ended or is paid off. */
  over: boolean;
  /** Worth a goal of its own without being asked for one. */
  worthSaving: boolean;
  /** The newest first. */
  payments: Payment[];
  /** How many days before it is due a payment is already the one; null: any. */
  early: number | null;
  /** After how many months the next one is due; null: it is the last. */
  every: number | null;
}

/**
 * The payment a goal was saving for, once it is made. `savedUntil` is the day
 * it was due when the goal began: an earlier payment was an earlier bill.
 */
export function paymentFor(
  payable: Payable,
  savedUntil: Day,
  declined: (paymentId: string) => boolean,
): Payment | null {
  const newest = payable.payments[0];
  if (!newest || declined(newest.id)) return null;
  return payable.early === null ||
    newest.day >= addDays(savedUntil, -payable.early)
    ? newest
    : null;
}

/** What a goal needs and by when; null: it says so itself. */
export function targetFor(payable: Payable, payment: Payment | null) {
  if (payment) return { amount: payment.amount, due: payment.day };
  // A bill that ended says nothing about the next one. A loan's last payment
  // stays what it is.
  if (payable.over && payable.kind === 'bill') return null;
  return { amount: payable.amount, due: payable.due };
}
