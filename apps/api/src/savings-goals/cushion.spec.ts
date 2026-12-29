import {
  averageUntil,
  type CostLine,
  costMonths,
  cushionAmount,
  monthlyCosts,
  monthsCovered,
} from './cushion';

const months = ['2026-01', '2026-02'];
const line = (over: Partial<CostLine> = {}): CostLine => ({
  month: '2026-01',
  categoryId: 'food',
  amount: -100,
  loan: false,
  ...over,
});
const costs = (lines: CostLine[], essential: string[] = []) =>
  monthlyCosts(lines, months, (id) => essential.includes(id));

describe('costMonths', () => {
  it('are the complete ones, without the first that is seldom whole', () => {
    expect(costMonths('2025-11', '2026-03')).toEqual([
      '2025-12',
      '2026-01',
      '2026-02',
    ]);
    expect(costMonths('2026-03', '2026-03')).toEqual([]);
    expect(costMonths(null, '2026-03')).toEqual([]);
  });
});

describe('monthlyCosts', () => {
  it('adds up everything, and apart what is essential', () => {
    const found = costs(
      [
        line(),
        line({ amount: -20.55, month: '2026-02' }),
        line({ categoryId: 'fun', amount: -60 }),
        line({ categoryId: null, amount: -5 }),
        line({ month: '2026-03', amount: -999 }),
      ],
      ['food'],
    );
    expect(found.all).toEqual([16500, 2055]);
    expect(found.essential).toEqual([10000, 2055]);
    expect(found.categories.get('fun')).toEqual([6000, 0]);
  });

  it('counts loan payments whole, and always as essential', () => {
    const found = costs([line({ categoryId: null, amount: -700, loan: true })]);
    expect(found).toMatchObject({
      all: [70000, 0],
      essential: [70000, 0],
      loans: [70000, 0],
    });
  });

  it('takes refunds off, but never below nothing', () => {
    const found = costs([
      line(),
      line({ amount: 30 }),
      line({ categoryId: 'fun', amount: 80 }),
    ]);
    expect(found.all).toEqual([7000, 0]);
  });
});

describe('averageUntil', () => {
  it('needs three months', () => {
    expect(averageUntil([100, 200], 1)).toBeNull();
    expect(averageUntil([100, 200, 600], 2)).toBe(300);
    expect(averageUntil([], -1)).toBeNull();
  });

  it('looks back a year from the month asked for', () => {
    const costs = [9000, ...new Array<number>(12).fill(100), 1300];
    expect(averageUntil(costs, 12)).toBe(100);
    expect(averageUntil(costs, 13)).toBe(200);
  });
});

describe('monthsCovered', () => {
  it('never says more than there is', () => {
    expect(monthsCovered(499900, 100000)).toBe(4.9);
    expect(monthsCovered(500000, 100000)).toBe(5);
    expect(monthsCovered(-100, 100000)).toBe(0);
  });

  it('is not known without a cost', () => {
    expect(monthsCovered(500000, null)).toBeNull();
    expect(monthsCovered(500000, 0)).toBeNull();
  });
});

it('asks for whole units', () => {
  expect(cushionAmount(123456, 6)).toBe(7408);
  expect(cushionAmount(100000, 3)).toBe(3000);
});
