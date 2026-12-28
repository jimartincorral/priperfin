import {
  firstDay,
  monthEnds,
  NetWorthFacts,
  netWorthParts,
  totalsAt,
} from './net-worth';

const facts = (over: Partial<NetWorthFacts> = {}): NetWorthFacts => ({
  accounts: [],
  allStarts: [],
  entries: [],
  investments: [],
  ...over,
});
const account = (id: string, over: object = {}) => ({
  id,
  name: id,
  type: 'DEBIT',
  initialBalance: 0,
  monthly: [],
  ...over,
});
const at = (f: NetWorthFacts, ...days: string[]) => {
  const parts = netWorthParts(f, days);
  return days.map((_, i) => totalsAt(parts, i));
};

describe('net worth', () => {
  it('adds the accounts up and takes off what is owed on cards', () => {
    const [now] = at(
      facts({
        accounts: [
          account('bank', { initialBalance: 1000 }),
          account('visa', { type: 'CREDIT', initialBalance: 150 }),
        ],
        entries: [
          { day: '2026-11-03', amount: -200, accountId: 'bank' },
          { day: '2026-11-04', amount: -50.5, accountId: 'visa' },
        ],
      }),
      '2026-11-30',
    );
    expect(now).toEqual({
      total: 599.5,
      accounts: 800,
      cards: -200.5,
      other: 0,
      investments: 0,
    });
  });

  it('does not change when money goes into an investment, only when that moves', () => {
    const [before, after, valued] = at(
      facts({
        accounts: [account('bank', { initialBalance: 3000 })],
        entries: [{ day: '2026-11-10', amount: -1000, accountId: 'bank' }],
        investments: [
          {
            id: 'i',
            name: 'Fund',
            facts: {
              openingAmount: 0,
              openingDay: null,
              moves: [{ day: '2026-11-10', amount: 1000 }],
              values: [{ day: '2026-12-31', value: 1025 }],
            },
          },
        ],
      }),
      '2026-11-09',
      '2026-11-10',
      '2026-12-31',
    );
    expect(before.total).toBe(3000);
    expect(after).toMatchObject({
      total: 3000,
      accounts: 2000,
      investments: 1000,
    });
    expect(valued.total).toBe(3025);
  });

  it('looks back from the first starting balance set, without a jump', () => {
    const f = facts({
      accounts: [
        account('bank', { monthly: [{ month: '2026-10', balance: 5000 }] }),
      ],
      entries: [
        { day: '2026-08-15', amount: 300, accountId: 'bank' },
        { day: '2026-09-15', amount: -100, accountId: 'bank' },
        { day: '2026-10-15', amount: -40, accountId: 'bank' },
      ],
    });
    expect(
      at(f, '2026-07-31', '2026-08-31', '2026-09-30', '2026-10-31').map(
        (t) => t.total,
      ),
    ).toEqual([4800, 5100, 5000, 4960]);
  });

  it('shows what belongs to no account', () => {
    const entries = [
      { day: '2026-11-03', amount: -20, accountId: null },
      { day: '2026-11-04', amount: -30, accountId: 'deleted' },
      { day: '2026-11-05', amount: 100, accountId: 'bank' },
    ];
    const accounts = [account('bank')];
    expect(at(facts({ accounts, entries }), '2026-11-30')[0]).toMatchObject({
      total: 50,
      other: -50,
    });
    // With an all-accounts starting balance: what that has beyond the accounts
    const [now] = at(
      facts({
        accounts,
        entries,
        allStarts: [{ month: '2026-11', balance: 700 }],
      }),
      '2026-11-30',
    );
    expect(now).toMatchObject({ total: 750, accounts: 100, other: 650 });
  });

  it('lists no such part when there is nothing in it', () => {
    const parts = netWorthParts(facts({ accounts: [account('bank')] }), [
      '2026-11-30',
    ]);
    expect(parts.map((p) => p.kind)).toEqual(['account']);
  });

  it('starts with the first thing recorded', () => {
    expect(firstDay(facts())).toBeNull();
    expect(
      firstDay(
        facts({
          entries: [{ day: '2026-05-02', amount: 1, accountId: null }],
          investments: [
            {
              id: 'i',
              name: 'Fund',
              facts: {
                openingAmount: 10,
                openingDay: '2026-03-01',
                values: [],
                moves: [],
              },
            },
          ],
        }),
      ),
    ).toBe('2026-03-01');
  });

  it('goes by the ends of months, and today', () => {
    expect(monthEnds('2025-12', '2026-02-10')).toEqual([
      '2025-12-31',
      '2026-01-31',
      '2026-02-10',
    ]);
    expect(monthEnds('2024-02', '2024-03-01')).toEqual([
      '2024-02-29',
      '2024-03-01',
    ]);
    expect(monthEnds('2026-02', '2026-02-10')).toEqual(['2026-02-10']);
  });
});
