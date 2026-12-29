import { bankWording, Named, PayeeBook } from '../payees/payee-names';
import type { PayeesService } from '../payees/payees.service';

/** For tests of other services: no names, and texts as the bank writes them. */
export const payeesMock = (payees: Named[] = [], tidy = false) => {
  const book = new PayeeBook(payees, bankWording([]), tidy);
  return {
    book: () => Promise.resolve(book),
    names: () => Promise.resolve(book),
    titles: () => Promise.resolve(new Map<string, string>()),
    suggestions: () => Promise.resolve([]),
  } as unknown as PayeesService;
};
