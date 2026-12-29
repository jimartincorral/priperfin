import { Prisma } from '../generated/client';
import { payeesMock } from '../test/payees-mock';
import { PrismaService } from '../prisma/prisma.service';
import { search, type SearchRow } from './transaction-search';
import { TransactionSearchService } from './transaction-search.service';

const car = { name: 'Car', icon: '🚗', parentName: 'Transport' };
let n = 0;
const row = (over: Partial<SearchRow> = {}): SearchRow => ({
  id: `t${++n}`,
  day: '2025-03-10',
  amount: -50,
  description: 'CARD GARAGE LÓPEZ',
  title: 'CARD GARAGE LÓPEZ',
  notes: null,
  merchant: null,
  iban: null,
  category: null,
  accountName: 'Main',
  pending: false,
  kind: null,
  debtPart: null,
  exceptional: false,
  parts: [],
  ...over,
});
const find = (rows: SearchRow[], q: string, year?: number, limit = 50) =>
  search(rows, q, { year, limit });
const finds = (over: Partial<SearchRow>, q: string) =>
  find([row(over)], q).count === 1;

describe('what a search finds', () => {
  it.each([
    ['lopez', true],
    ['López garage', true],
    ['GARAGE  card', true],
    ['garage perez', false],
  ])('"%s" in any order, without accents or capitals: %s', (q, found) => {
    expect(finds({}, q)).toBe(found);
  });

  it('looks in the notes, the payee and the category with its group', () => {
    expect(finds({ notes: 'New tyres' }, 'tyres')).toBe(true);
    expect(finds({ merchant: 'Lopez Motor' }, 'motor')).toBe(true);
    // The name it is shown by, and still the bank's text
    expect(finds({ title: 'My garage' }, 'my lopez')).toBe(true);
    expect(finds({ category: car }, 'transport car')).toBe(true);
    // One word from each
    expect(finds({ category: car, notes: 'tyres' }, 'car tyres')).toBe(true);
  });

  it('finds nothing for nothing', () => {
    expect(find([row()], '   ')).toMatchObject({
      count: 0,
      years: [],
      first: null,
    });
    expect(find([row()], '€').count).toBe(0);
  });

  it.each([
    ['1234', true],
    ['1.234', true],
    ['1,234.5', true],
    ['1.234,56', true],
    ['1234,5', true],
    ['1234.56€', true],
    ['-1234,56', true],
    ['123', false],
    ['234', false],
    ['1234,6', false],
    ['01234', false],
  ])('"%s" as the amount 1,234.56: %s', (q, found) => {
    expect(finds({ amount: -1234.56, description: 'X' }, q)).toBe(found);
  });

  it('takes a number in a text as a whole, or the end of a long one', () => {
    expect(finds({ description: 'INVOICE 640' }, '640')).toBe(true);
    expect(finds({ description: 'INVOICE 16405' }, '640')).toBe(false);
    expect(finds({ description: 'CARD 4540123456781234' }, '1234')).toBe(true);
    expect(finds({ description: 'CARD 4540123456781234' }, '2345')).toBe(false);
  });

  it('takes a year as the year it was paid', () => {
    const rows = [row({ day: '2024-05-01' }), row({ day: '2025-05-01' })];
    expect(find(rows, 'garage 2024').transactions.map((t) => t.day)).toEqual([
      '2024-05-01',
    ]);
  });

  it('finds an account number as banks print it, and never by a short word', () => {
    const iban = 'ES9121000418450200051332';
    expect(finds({ iban }, 'ES91 2100 0418 4502')).toBe(true);
    expect(finds({ iban }, 'es9121000418')).toBe(true);
    expect(finds({ iban, description: 'X' }, 'es')).toBe(false);
    expect(finds({ iban, description: 'X' }, '2100')).toBe(false);
    expect(finds({ description: 'GOLF AB12' }, 'ab12 golf')).toBe(true);
  });
});

describe('what it comes to', () => {
  it('adds up every year, with the empty ones in between', () => {
    const found = find(
      [
        row({ day: '2022-06-01', amount: -0.1 }),
        row({ day: '2025-01-02', amount: -100 }),
        row({ day: '2025-02-02', amount: 30 }), // Money back
        row({ day: '2022-07-01', amount: -0.2 }),
      ],
      'garage',
    );
    expect(found).toMatchObject({
      count: 4,
      paid: 100.3,
      received: 30,
      first: '2022-06-01',
      last: '2025-02-02',
      listed: 4,
      years: [
        { year: 2025, count: 2, paid: 100, received: 30 },
        { year: 2024, count: 0, paid: 0, received: 0 },
        { year: 2023, count: 0, paid: 0, received: 0 },
        { year: 2022, count: 2, paid: 0.3, received: 0 },
      ],
    });
    expect(found.transactions[0].day).toBe('2025-02-02');
  });

  it('lists one year, and still adds up all of them', () => {
    const rows = [
      row({ day: '2024-01-01' }),
      row({ day: '2025-01-01' }),
      row({ day: '2025-01-02' }),
    ];
    const found = find(rows, 'garage', 2025, 1);
    expect(found).toMatchObject({ count: 3, listed: 2, paid: 150 });
    expect(found.transactions.map((t) => t.day)).toEqual(['2025-01-02']);
    expect(find(rows, 'garage', 2020)).toMatchObject({
      listed: 0,
      transactions: [],
    });
  });

  it('lists transfers between own accounts without adding them up', () => {
    expect(find([row({ kind: 'transfer' }), row()], 'garage')).toMatchObject({
      count: 2,
      transfers: 1,
      paid: 50,
    });
  });

  it('adds up loan payments and investments whole, and says what was not spending', () => {
    const found = find(
      [
        row({ kind: 'loan', amount: -300, debtPart: -240 }),
        row({ kind: 'loan', amount: -5000, debtPart: -5000 }),
        row({ kind: 'investment', amount: -100 }),
      ],
      'garage',
    );
    expect(found).toMatchObject({
      transfers: 0,
      paid: 5400,
      notSpending: 5340,
    });
  });

  describe('of one that is split', () => {
    const split = row({
      description: 'SUPERMARKET',
      amount: -100,
      parts: [
        {
          amount: -80,
          description: null,
          exceptional: false,
          category: { name: 'Food', icon: '', parentName: null },
        },
        {
          amount: -20,
          description: 'Birthday',
          exceptional: true,
          category: { name: 'Gifts', icon: '', parentName: null },
        },
      ],
    });
    it.each([
      ['supermarket', 100],
      ['gifts', 20],
      ['supermarket birthday', 20],
      ['supermarket 80', 80],
    ])('"%s" counts %d', (q, paid) => {
      const found = find([split], q);
      expect(found.paid).toBe(paid);
      expect(found.transactions[0]).toMatchObject({
        amount: -100,
        matched: -paid,
      });
    });
    it.each([
      ['supermarket', null],
      ['gifts', 'Gifts'],
    ])('"%s" is in the category %s', (q, name) => {
      const [found] = find([split], q).transactions;
      expect(found.category?.name ?? null).toBe(name);
      expect(found.split).toBe(!name);
    });
    it('needs every word in the same part', () => {
      expect(find([split], 'food gifts').count).toBe(0);
    });
  });
});

describe('TransactionSearchService', () => {
  const D = (value: number) => new Prisma.Decimal(value);
  const base = {
    notes: null,
    merchant: null,
    counterpartyIban: null,
    categoryId: 'car',
    accountId: 'a',
    pending: false,
    isTransfer: false,
    investmentId: null,
    loanId: null,
    debtPart: null,
    date: new Date('2025-03-10T00:00:00Z'),
  };
  const prisma = {
    transaction: { findMany: jest.fn() },
    transactionSplit: { findMany: jest.fn() },
    category: { findMany: jest.fn() },
    account: { findMany: jest.fn() },
  };
  const service = new TransactionSearchService(
    prisma as unknown as PrismaService,
    payeesMock(),
  );

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.transactionSplit.findMany.mockResolvedValue([
      {
        parentId: 'split',
        amount: D(-5),
        description: 'Garage oil',
        categoryId: null,
      },
    ]);
    prisma.category.findMany.mockResolvedValue([
      { id: 'transport', name: 'Transport', icon: '🚌', parentId: null },
      { id: 'car', name: 'Car', icon: '🚗', parentId: 'transport' },
    ]);
    prisma.account.findMany.mockResolvedValue([{ id: 'a', name: 'Main' }]);
  });

  it('searches the profile only, and names what it finds', async () => {
    prisma.transaction.findMany.mockResolvedValue([
      { ...base, id: 'plain', amount: D(-60), description: 'Garage' },
      {
        ...base,
        id: 'own',
        amount: D(-70),
        description: 'Garage',
        isTransfer: true,
      },
      {
        ...base,
        id: 'loan',
        amount: D(-80),
        description: 'Garage',
        isTransfer: true,
        loanId: 'l',
        debtPart: D(-80),
      },
      {
        ...base,
        id: 'fund',
        amount: D(-90),
        description: 'Garage',
        isTransfer: true,
        investmentId: 'i',
      },
      { ...base, id: 'split', amount: D(-15), description: 'Shop' },
    ]);
    const found = await service.find({ q: 'garage' }, 'p1');
    for (const [model, where] of [
      ['transaction', { profileId: 'p1' }],
      ['transactionSplit', { parent: { profileId: 'p1' } }],
      ['category', { profileId: 'p1' }],
      ['account', { profileId: 'p1' }],
    ] as const) {
      expect(prisma[model].findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where }),
      );
    }
    expect(found).toMatchObject({
      count: 5,
      transfers: 1,
      paid: 235,
      notSpending: 170,
    });
    expect(
      Object.fromEntries(found.transactions.map((t) => [t.id, t.kind])),
    ).toEqual({
      plain: null,
      own: 'transfer',
      loan: 'loan',
      fund: 'investment',
      split: null,
    });
    expect(found.transactions.find((t) => t.id === 'plain')).toEqual({
      id: 'plain',
      day: '2025-03-10',
      amount: -60,
      matched: -60,
      description: 'Garage',
      title: 'Garage',
      notes: null,
      category: { name: 'Car', icon: '🚗', parentName: 'Transport' },
      accountName: 'Main',
      split: false,
      pending: false,
      exceptional: false,
      kind: null,
    });
  });

  it('does not load anything for an empty search', async () => {
    expect((await service.find({ q: ' ' }, 'p1')).count).toBe(0);
    expect(prisma.transaction.findMany).not.toHaveBeenCalled();
  });
});
