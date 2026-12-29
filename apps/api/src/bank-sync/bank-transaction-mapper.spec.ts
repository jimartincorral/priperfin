import * as crypto from 'crypto';
import {
  bankTransactionState,
  describeBankTransaction,
  mapBankTransaction,
  pickBankBalance,
} from './bank-transaction-mapper';
import { BankTransaction } from './interfaces/enable-banking.interface';

const tx = (over: Partial<BankTransaction>): BankTransaction => ({
  transaction_amount: { amount: '10.00', currency: 'EUR' },
  booking_date: '2026-11-02',
  ...over,
});

describe('bankTransactionState', () => {
  it('treats a missing status as booked', () => {
    expect(bankTransactionState({})).toBe('booked');
    expect(bankTransactionState({ status: 'BOOK' })).toBe('booked');
  });

  it('holds back pending, held and scheduled transactions', () => {
    for (const status of ['PDNG', 'pdng', 'HOLD', 'SCHD', 'PENDING']) {
      expect(bankTransactionState({ status })).toBe('pending');
    }
  });

  it('drops cancelled and rejected transactions', () => {
    expect(bankTransactionState({ status: 'CNCL' })).toBe('void');
    expect(bankTransactionState({ status: 'RJCT' })).toBe('void');
  });
});

describe('describeBankTransaction', () => {
  it('names the payee on money going out', () => {
    const result = describeBankTransaction(
      tx({
        credit_debit_indicator: 'DBIT',
        creditor: { name: 'Corner Shop' },
        debtor: { name: 'Account Holder' },
        remittance_information: ['Card 1234'],
      }),
    );
    expect(result).toEqual({ description: 'Corner Shop', notes: 'Card 1234' });
  });

  it('names the payer on money coming in, not the account holder', () => {
    const result = describeBankTransaction(
      tx({
        credit_debit_indicator: 'CRDT',
        creditor: { name: 'Account Holder' },
        debtor: { name: 'Acme Payroll' },
        remittance_information: ['Salary November'],
      }),
    );
    expect(result).toEqual({
      description: 'Acme Payroll',
      notes: 'Salary November',
    });
  });

  it('falls back to the remittance text when the other party is missing', () => {
    const result = describeBankTransaction(
      tx({
        credit_debit_indicator: 'CRDT',
        creditor: { name: 'Account Holder' },
        remittance_information: ['Refund order 42'],
      }),
    );
    expect(result).toEqual({ description: 'Refund order 42', notes: null });
  });

  it('reads top-level names and skips repeated text', () => {
    const result = describeBankTransaction(
      tx({
        credit_debit_indicator: 'DBIT',
        creditor_name: 'Utility Co',
        remittance_information: ['UTILITY CO'],
        additional_information: 'Direct debit',
      }),
    );
    expect(result).toEqual({
      description: 'Utility Co',
      notes: 'Direct debit',
    });
  });

  it("uses the holder's own name only when nothing else was sent", () => {
    expect(
      describeBankTransaction(
        tx({
          credit_debit_indicator: 'CRDT',
          creditor: { name: 'Account Holder' },
        }),
      ).description,
    ).toBe('Account Holder');
    expect(describeBankTransaction(tx({})).description).toBe(
      'Bank Transaction',
    );
  });
});

describe('mapBankTransaction', () => {
  it('signs the amount by direction and prefers value_date', () => {
    const dto = mapBankTransaction(
      tx({
        transaction_id: 'abc',
        credit_debit_indicator: 'DBIT',
        value_date: '2026-11-01',
        transaction_amount: { amount: '45.50', currency: 'EUR' },
      }),
      'acc-1',
    );
    expect(dto).toMatchObject({
      amount: -45.5,
      date: new Date('2026-11-01').toISOString(),
      externalId: 'abc',
      accountId: 'acc-1',
    });
  });

  it("records the other party's IBAN, normalised", () => {
    const out = mapBankTransaction(
      tx({
        credit_debit_indicator: 'DBIT',
        creditor_account: { iban: 'es76 2077 0024 0031 0257 5766' },
        debtor_account: { iban: 'ES9121000418450200051332' },
      }),
      'acc-1',
    );
    expect(out?.counterpartyIban).toBe('ES7620770024003102575766');

    const incoming = mapBankTransaction(
      tx({
        credit_debit_indicator: 'CRDT',
        creditor_account: { iban: 'ES9121000418450200051332' },
        debtor_account: { iban: 'ES7620770024003102575766' },
      }),
      'acc-1',
    );
    expect(incoming?.counterpartyIban).toBe('ES7620770024003102575766');

    expect(mapBankTransaction(tx({}), 'acc-1')?.counterpartyIban).toBeNull();
  });

  it('records the merchant category code as four digits', () => {
    expect(
      mapBankTransaction(tx({ merchant_category_code: '5411' }), 'acc-1')
        ?.merchantCategoryCode,
    ).toBe('5411');
    expect(
      mapBankTransaction(tx({ merchant_category_code: '742' }), 'acc-1')
        ?.merchantCategoryCode,
    ).toBe('0742');
    expect(
      mapBankTransaction(tx({ merchant_category_code: 'n/a' }), 'acc-1')
        ?.merchantCategoryCode,
    ).toBeNull();
  });

  it('knows cash that was taken out without a merchant category code', () => {
    const code = (over: Parameters<typeof tx>[0]) =>
      mapBankTransaction(
        tx({ credit_debit_indicator: 'DBIT', ...over }),
        'acc-1',
      )?.merchantCategoryCode;
    expect(code({ bank_transaction_code: 'PMNT-CCRD-CWDL' })).toBe('6011');
    expect(
      code({ bank_transaction_code: { code: 'CCRD', sub_code: 'CWDL' } }),
    ).toBe('6011');
    expect(code({ bank_transaction_code: 'PMNT-CCRD-POSD' })).toBeNull();
    // Money that came back
    expect(
      code({
        credit_debit_indicator: 'CRDT',
        bank_transaction_code: 'PMNT-CCRD-CWDL',
      }),
    ).toBeNull();
    // What the card network says goes first
    expect(
      code({
        bank_transaction_code: 'PMNT-CCRD-CWDL',
        merchant_category_code: '6010',
      }),
    ).toBe('6010');
  });

  it('returns null for a zero amount', () => {
    expect(
      mapBankTransaction(
        tx({ transaction_amount: { amount: '0', currency: 'EUR' } }),
        'acc-1',
      ),
    ).toBeNull();
  });

  it('keeps the fallback ID earlier versions built for unreferenced transactions', () => {
    const dto = mapBankTransaction(
      tx({
        credit_debit_indicator: 'CRDT',
        creditor: { name: 'Account Holder' },
        debtor: { name: 'Acme Payroll' },
        transaction_amount: { amount: '1500.00', currency: 'EUR' },
      }),
      'acc-1',
    );
    // Earlier versions described this as the creditor, and hashed that.
    const legacy = crypto
      .createHash('sha256')
      .update('acc-1|2026-11-02|1500.00|account holder')
      .digest('hex');
    expect(dto?.description).toBe('Acme Payroll');
    expect(dto?.externalId).toBe(legacy);
  });
});

describe('pickBankBalance', () => {
  it('prefers closing booked, then interim booked, over available', () => {
    expect(
      pickBankBalance([
        { balance_type: 'ITAV', balance_amount: { amount: '90' } },
        { balance_type: 'ITBD', balance_amount: { amount: '100' } },
      ]),
    ).toEqual({ amount: 100, booked: true, asOf: null });
    expect(
      pickBankBalance([
        { balance_type: 'ITBD', balance_amount: { amount: '100' } },
        { balance_type: 'closingBooked', balance_amount: { amount: '120' } },
      ]),
    ).toEqual({ amount: 120, booked: true, asOf: null });
    expect(
      pickBankBalance([
        { balance_type: 'XPCD', balance_amount: { amount: '80' } },
        { balance_type: 'ITAV', balance_amount: { amount: '90' } },
      ]),
    ).toEqual({ amount: 80, booked: false, asOf: null });
  });

  it('passes on the day the figure is for', () => {
    const dated = (reference_date: string | null) =>
      pickBankBalance([
        {
          balance_type: 'CLBD',
          balance_amount: { amount: '1' },
          reference_date,
        },
      ])?.asOf;
    expect(dated('2026-12-24')).toBe('2026-12-24');
    expect(dated('2026-12-24T23:00:00Z')).toBe('2026-12-24');
    expect(dated('yesterday')).toBeNull();
    expect(dated(null)).toBeNull();
  });

  it('falls back to the first balance, and to null when there is none', () => {
    expect(
      pickBankBalance([
        { balance_type: 'OTHR', balance_amount: { amount: '-5.5' } },
      ]),
    ).toEqual({ amount: -5.5, booked: false, asOf: null });
    expect(pickBankBalance([])).toBeNull();
    expect(pickBankBalance(undefined as any)).toBeNull();
  });
});
