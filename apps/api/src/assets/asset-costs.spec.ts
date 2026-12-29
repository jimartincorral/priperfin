import {
  type CostRow,
  costsPerAsset,
  costYears,
  figuresOf,
  kmPerYear,
  lastYear,
  maybePrice,
  pacedWorth,
  partsOf,
  perKm,
  soldOn,
} from './asset-costs';
import type { AssetFacts } from './asset-engine';

const today = '2026-12-20';
let next = 0;
/** One payment, in whole units of money. */
const row = (
  day: string,
  amount: number,
  categoryId: string | null,
  over: Partial<CostRow> = {},
): CostRow => ({
  id: `t${++next}`,
  day,
  description: 'x',
  assetId: null,
  leftOut: false,
  loanId: null,
  recurringId: null,
  lines: [{ categoryId, cost: amount * 100, paid: amount * 100 }],
  ...over,
});
const links = {
  loans: new Map([['carloan', 'car']]),
  bills: new Map([['policy', 'car']]),
  categories: new Map([
    ['fuel', 'car'],
    ['insurance', 'home'],
  ]),
};
const facts = (
  values: Array<[string, number]>,
  yearlyChange: number | null = null,
): AssetFacts => ({
  yearlyChange,
  values: values.map(([day, value]) => ({ day, value })),
});

describe('costsPerAsset', () => {
  const owners = (r: CostRow) =>
    [...costsPerAsset([r], links)].map(([id, costs]) => [
      id,
      costs.map((c) => `${c.kind}:${c.of}`),
    ]);

  it('goes by the category', () => {
    expect(owners(row('2026-01-01', 50, 'fuel'))).toEqual([
      ['car', ['category:fuel']],
    ]);
    expect(owners(row('2026-01-01', 50, 'food'))).toEqual([]);
    expect(owners(row('2026-01-01', 50, null))).toEqual([]);
  });

  it('by its bill first: two policies share a category', () => {
    const policy = row('2026-01-01', 400, 'insurance', {
      recurringId: 'policy',
    });
    expect(owners(policy)).toEqual([['car', ['bill:policy']]]);
    // Another bill, of which nothing was said
    const other = row('2026-01-01', 200, 'insurance', { recurringId: 'gas' });
    expect(owners(other)).toEqual([['home', ['category:insurance']]]);
  });

  it('by its loan before its category', () => {
    const payment = row('2026-01-01', 20, 'insurance', { loanId: 'carloan' });
    expect(owners(payment)).toEqual([['car', ['loan:carloan']]]);
  });

  it('and first of all by what was said about it alone', () => {
    const said = { assetId: 'home', recurringId: 'policy' };
    expect(owners(row('2026-01-01', 9, 'fuel', said))).toEqual([
      ['home', ['category:fuel']],
    ]);
    expect(owners(row('2026-01-01', 9, null, { assetId: 'home' }))).toEqual([
      ['home', ['none:null']],
    ]);
    const out = { leftOut: true, recurringId: 'policy' };
    expect(owners(row('2026-01-01', 9, 'fuel', out))).toEqual([]);
  });

  it('takes a divided payment apart', () => {
    const divided = row('2026-01-01', 0, null, {
      lines: [
        { categoryId: 'fuel', cost: 4000, paid: 4000 },
        { categoryId: 'food', cost: 1000, paid: 1000 },
        { categoryId: 'insurance', cost: 500, paid: 500 },
      ],
    });
    expect(owners(divided)).toEqual([
      ['car', ['category:fuel']],
      ['home', ['category:insurance']],
    ]);
  });
});

describe('what it is worth', () => {
  it('goes from one typed-in figure to the next day by day', () => {
    const car = facts([
      ['2025-01-01', 20000],
      ['2026-01-01', 16350],
    ]);
    expect(pacedWorth(car, '2025-01-01')).toBe(2_000_000);
    // 3,650 in 365 days is 10 a day
    expect(pacedWorth(car, '2025-01-11')).toBe(1_990_000);
    expect(pacedWorth(car, '2026-06-01')).toBe(1_635_000);
    expect(pacedWorth(car, '2024-06-01')).toBe(2_000_000);
  });

  it('follows its yearly change after the last one', () => {
    const car = facts([['2025-01-01', 10000]], -10);
    expect(pacedWorth(car, '2026-01-01') / 100).toBeCloseTo(9000, -1);
  });

  it('does not take a sale for a loss', () => {
    const car = facts([
      ['2025-01-01', 10000],
      ['2026-05-10', 0],
    ]);
    expect(soldOn(car, today)).toBe('2026-05-10');
    expect(soldOn(car, '2026-05-09')).toBeNull();
    expect(pacedWorth(car, '2026-05-10')).toBe(1_000_000);
  });
});

describe('lastYear', () => {
  const car = facts([['2020-03-15', 20000]]);

  it('is the last twelve complete months', () => {
    expect(lastYear(car, '2020-01-01', today)).toEqual({
      from: '2025-12-01',
      until: '2026-12-01',
      months: 12,
    });
  });

  it('is shorter when it is not theirs, or not recorded, for that long', () => {
    expect(lastYear(car, '2026-06-01', today)).toMatchObject({
      from: '2026-06-01',
      months: 6,
    });
    const recent = lastYear(facts([['2026-10-16', 1]]), '2020-01-01', today)!;
    expect(recent.from).toBe('2026-10-16');
    expect(recent.months).toBeCloseTo(1.5, 1);
    expect(
      lastYear(facts([['2026-11-10', 1]]), '2020-01-01', today),
    ).toBeNull();
    expect(lastYear(car, null, today)).toBeNull();
  });

  it('ends with the sale', () => {
    const sold = facts([
      ['2020-03-15', 20000],
      ['2026-05-10', 0],
    ]);
    expect(lastYear(sold, '2020-01-01', today)).toEqual({
      from: '2025-05-10',
      until: '2026-05-10',
      months: 12,
    });
  });
});

it('costYears has each calendar year, the newest first', () => {
  const years = costYears(facts([['2024-07-01', 1]]), '2020-01-01', today);
  expect(years.map(({ from, until }) => [from, until])).toEqual([
    ['2026-01-01', '2026-12-21'],
    ['2025-01-01', '2026-01-01'],
    ['2024-07-01', '2025-01-01'],
  ]);
  expect(years.map((y) => Math.round(y.months))).toEqual([12, 12, 6]);
  expect(costYears(facts([['2026-12-01', 1]]), '2027-01-01', today)).toEqual(
    [],
  );
});

describe('the figures', () => {
  const span = { from: '2025-12-01', until: '2026-12-01', months: 12 };
  const costs = () =>
    costsPerAsset(
      [
        row('2025-11-30', 999, 'fuel'),
        row('2025-12-01', 60, 'fuel'),
        row('2026-11-30', 40, 'fuel'),
        row('2026-12-01', 999, 'fuel'),
        row('2026-03-01', 300, 'insurance', { recurringId: 'policy' }),
        row('2026-04-01', -20, 'fuel'),
        row('2026-05-01', 0, 'other', {
          loanId: 'carloan',
          lines: [{ categoryId: 'other', cost: 1500, paid: 21000 }],
        }),
      ],
      links,
    ).get('car')!;

  it('add what was spent and what it lost', () => {
    const car = facts([
      ['2025-12-01', 10000],
      ['2026-12-01', 9000],
    ]);
    expect(figuresOf(costs(), car, span, today)).toEqual({
      // 60 + 40 - 20 + 300, and 15 of interest
      spent: 39_500,
      lost: 100_000,
      gained: 0,
      total: 139_500,
      // The loan payment whole
      paid: 59_000,
    });
  });

  it('tell a gain apart', () => {
    const home = facts([
      ['2025-12-01', 200000],
      ['2026-12-01', 206000],
    ]);
    expect(figuresOf(costs(), home, span, today)).toMatchObject({
      lost: 0,
      gained: 600_000,
      total: 39_500,
    });
  });

  it('do not look ahead of today', () => {
    const year = { from: '2026-01-01', until: '2027-01-01', months: 12 };
    const car = facts([['2026-01-01', 10000]], -10);
    const day = '2026-07-02';
    const { lost } = figuresOf([], car, year, day);
    expect(lost).toBe(1_000_000 - pacedWorth(car, day));
  });

  it('show what they consist of, the dearest first', () => {
    const parts = partsOf(costs(), span);
    expect(parts.map((p) => [p.kind, p.of, p.cost])).toEqual([
      ['bill', 'policy', 30_000],
      ['category', 'fuel', 8_000],
      ['loan', 'carloan', 1_500],
    ]);
    expect(parts[1].payments.map((p) => p.day)).toEqual([
      '2026-11-30',
      '2026-04-01',
      '2025-12-01',
    ]);
  });
});

it('maybePrice asks about large payments from when it was bought', () => {
  const car = facts([['2026-02-01', 20000]]);
  const of = (r: CostRow) =>
    maybePrice(costsPerAsset([r], links).get('car')!, car).length;
  expect(of(row('2026-02-03', 5000, 'fuel'))).toBe(1);
  expect(of(row('2026-02-03', 1999, 'fuel'))).toBe(0);
  expect(of(row('2026-04-20', 5000, 'fuel'))).toBe(0);
  expect(of(row('2026-01-31', 5000, 'fuel'))).toBe(0);
  // Said already
  expect(of(row('2026-02-03', 5000, 'fuel', { assetId: 'car' }))).toBe(0);
});

describe('kilometres', () => {
  it('are counted over about the last year', () => {
    expect(
      kmPerYear([
        { day: '2026-12-01', km: 60000 },
        { day: '2020-01-01', km: 0 },
        { day: '2025-12-01', km: 48000 },
      ]),
    ).toBeCloseTo(12000, -2);
  });

  it('need two readings some weeks apart', () => {
    const first = { day: '2026-06-01', km: 1000 };
    expect(kmPerYear([])).toBeNull();
    expect(kmPerYear([first])).toBeNull();
    expect(kmPerYear([first, { day: '2026-06-10', km: 1500 }])).toBeNull();
    expect(kmPerYear([first, { day: '2026-08-01', km: 1000 }])).toBeNull();
  });

  it('share a year of costs', () => {
    const half = { from: '2026-06-01', until: '2026-12-01', months: 6 };
    // 1,500 in half a year over 10,000 km a year: 0.30 each
    expect(perKm(150_000, half, 10_000)).toBe(30);
  });
});
