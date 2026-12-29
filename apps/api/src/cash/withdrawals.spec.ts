import { Withdrawals, type Candidate } from './withdrawals';

const t = (
  id: string,
  description: string,
  over: Partial<Candidate> = {},
): Candidate => ({
  id,
  accountId: 'bank',
  amount: -50,
  description,
  merchantCategoryCode: null,
  ...over,
});
const ids = (list: Candidate[]) => list.map((c) => c.id);

describe('Withdrawals', () => {
  it('knows them by the code for cash machines', () => {
    const { found, sure } = new Withdrawals(
      [
        t('a', 'OFICINA 1234', { merchantCategoryCode: '6011' }),
        t('b', 'MERCADO', { merchantCategoryCode: '5411' }),
        t('c', 'VENTANILLA', { merchantCategoryCode: '6010' }),
      ],
      [],
      [],
    );
    expect(ids(found)).toEqual(['a', 'c']);
    expect(ids(sure)).toEqual(['a', 'c']);
  });

  it('leaves out a fee and money that came in', () => {
    const code = { merchantCategoryCode: '6011' };
    const { found } = new Withdrawals(
      [
        t('fee', 'COMISION', { ...code, amount: -1.75 }),
        t('in', 'INGRESO', { ...code, amount: 100 }),
      ],
      [],
      [],
    );
    expect(found).toEqual([]);
  });

  it('asks about others of a payee the user put in once', () => {
    const { found, sure } = new Withdrawals(
      [t('b', 'REINTEGRO CAJERO 5555'), t('c', 'REINTEGRO CAJERO 7777')],
      [t('a', 'REINTEGRO CAJERO 1234')],
      [],
    );
    expect(ids(found)).toEqual(['b', 'c']);
    expect(sure).toEqual([]);
  });

  it('takes a new one in once most of that payee are', () => {
    const inWallets = ['1111', '2222', '3333'].map((n) =>
      t(n, `REINTEGRO CAJERO ${n}`),
    );
    const fresh = t('new', 'REINTEGRO CAJERO 5555');
    expect(ids(new Withdrawals([fresh], inWallets, []).sure)).toEqual(['new']);
    // Not on another account, nor when the user kept taking them out.
    expect(
      new Withdrawals([{ ...fresh, accountId: 'other' }], inWallets, []).found,
    ).toEqual([]);
    expect(new Withdrawals([fresh], inWallets, inWallets).sure).toEqual([]);
  });
});
