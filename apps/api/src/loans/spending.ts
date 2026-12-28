/**
 * How much of a payment is spending: all of it, except the part of a loan
 * payment that paid off the debt. That money is still the user's own, as less
 * debt. Every figure about spending goes through here; balances and the
 * Simulator use the whole amount, because all of it left the account.
 */
export interface Paid {
  amount: { toNumber(): number };
  debtPart?: { toNumber(): number } | null;
}

export const spendingOf = ({ amount, debtPart }: Paid): number =>
  debtPart
    ? Math.round((amount.toNumber() - debtPart.toNumber()) * 100) / 100
    : amount.toNumber();
