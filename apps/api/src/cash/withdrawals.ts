/**
 * Which payments took cash out of an account. By the card network's code for
 * cash machines or, where a bank does not pass that on, because the user put
 * the same payee's in a wallet before. No word lists: every bank and language
 * writes it differently.
 */
import { normalizePayee } from '../recurring/recurring-engine';

/** ISO 18245: cash over the counter, and from a machine. */
export const CASH_CODES = new Set(['6010', '6011']);

/** No machine gives less; what has its code and is less is a fee. */
const SMALLEST = 5;

export interface Candidate {
  id: string;
  accountId: string | null;
  /** Signed: money out is negative. */
  amount: number;
  description: string;
  merchantCategoryCode: string | null;
}

const payeeIn = (t: Pick<Candidate, 'accountId' | 'description'>) => {
  const payee = normalizePayee(t.description);
  return payee && `${t.accountId}|${payee}`;
};

const hasCode = (t: Candidate) =>
  !!t.merchantCategoryCode && CASH_CODES.has(t.merchantCategoryCode);

export class Withdrawals<T extends Candidate> {
  /** All that look like it. */
  readonly found: T[];
  /** Those of them that are sure enough to go in without asking. */
  readonly sure: T[];

  /**
   * @param free payments in no wallet, the user has not said anything about
   * @param inWallets withdrawals that are in one
   * @param leftOut those the user took out again
   */
  constructor(
    free: T[],
    inWallets: Pick<Candidate, 'accountId' | 'description'>[],
    leftOut: Pick<Candidate, 'accountId' | 'description'>[],
  ) {
    const count = (
      list: Pick<Candidate, 'accountId' | 'description'>[],
    ): Map<string, number> => {
      const by = new Map<string, number>();
      for (const t of list) {
        const payee = payeeIn(t);
        if (payee) by.set(payee, (by.get(payee) ?? 0) + 1);
      }
      return by;
    };
    const yes = count(inWallets);
    const no = count(leftOut);
    const paidOut = free.filter((t) => t.amount <= -SMALLEST);
    const open = count(paidOut.filter((t) => !hasCode(t)));

    this.found = paidOut.filter((t) => hasCode(t) || yes.has(payeeIn(t)));
    // One of many was put in by hand: the others may be something else, so the
    // user is asked. Once most of them are in, new ones follow.
    this.sure = this.found.filter((t) => {
      if (hasCode(t)) return true;
      const payee = payeeIn(t);
      return (
        (yes.get(payee) ?? 0) > (no.get(payee) ?? 0) + (open.get(payee) ?? 0)
      );
    });
  }
}
