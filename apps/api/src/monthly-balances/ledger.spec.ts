import { AccountLedger, addDays } from './ledger';

describe('AccountLedger', () => {
  const entries = [
    { day: '2026-11-03', amount: -20.1 },
    { day: '2026-10-20', amount: 100 },
    { day: '2026-11-03', amount: -0.2, pending: true },
    { day: '2026-12-01', amount: 10 },
  ];

  it('adds transactions to the initial balance, up to and including the day', () => {
    const ledger = new AccountLedger(
      { type: 'DEBIT', initialBalance: 50 },
      [],
      entries,
    );
    expect(ledger.at('2026-10-19')).toBe(5000);
    expect(ledger.at('2026-10-20')).toBe(15000);
    expect(ledger.at('2026-11-03')).toBe(12970);
    expect(ledger.at('2026-11-03', true)).toBe(12990);
    expect(ledger.at('2027-01-01')).toBe(13970);
  });

  it("starts again from a month's starting balance", () => {
    const ledger = new AccountLedger(
      { type: 'DEBIT', initialBalance: 50 },
      [{ month: '2026-11', balance: 200 }],
      entries,
    );
    expect(ledger.at('2026-10-31')).toBe(15000);
    expect(ledger.at('2026-11-01')).toBe(20000);
    expect(ledger.at('2026-12-31')).toBe(18970);
    expect(ledger.startFor('2026-10-31')).toEqual({ month: null, balance: 50 });
    expect(ledger.startFor('2026-12-31')).toEqual({
      month: '2026-11',
      balance: 200,
    });
  });

  it("counts a card's own figures as what is owed", () => {
    const ledger = new AccountLedger(
      { type: 'CREDIT', initialBalance: 80 },
      [],
      [{ day: '2026-11-03', amount: -20 }],
    );
    expect(ledger.at('2026-11-03')).toBe(-10000);
  });

  it('steps over months, years and clock changes', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-30', -2)).toBe('2026-03-28');
  });
});
