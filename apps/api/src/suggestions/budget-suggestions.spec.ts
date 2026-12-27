import { TimelineEntry } from '../budgets/budget-engine';
import { BudgetFacts } from '../budgets/budgets.service';
import { roundUp, suggestBudgets } from './budget-suggestions';

const budget = (
  amount: number | null,
  over: Partial<TimelineEntry> = {},
): TimelineEntry => ({
  amount,
  period: 'MONTHLY',
  rolloverFrom: null,
  until: null,
  ...over,
});

/** Spending per month, the last figure being November 2026. */
function facts(
  categoryId: string,
  timeline: TimelineEntry[],
  spent: number[],
  parentId: string | null = null,
): BudgetFacts {
  const at = (month: string) => {
    const [y, m] = month.split('-').map(Number);
    return spent[spent.length - 1 - ((2026 - y) * 12 + (11 - m))] ?? 0;
  };
  return { categoryId, parentId, timeline, spentIn: at };
}
const suggest = (list: BudgetFacts[], from = '2024-01') =>
  suggestBudgets(list, '2026-12', from);
const steady = (amount: number, months = 24) =>
  Array<number>(months).fill(amount);

describe('suggestBudgets', () => {
  it('offers a budget where money goes regularly', () => {
    const food = facts('food', [budget(null)], [380, 410, 395, 420, 402, 388]);
    expect(suggest([food], '2026-06')).toEqual([
      {
        kind: 'budget-new',
        categoryId: 'food',
        amount: 400,
        period: 'MONTHLY',
        current: null,
        typical: 398.5,
        count: 6,
        months: 6,
      },
    ]);
  });

  it('leaves small change, one-offs and too little history alone', () => {
    const food = facts('food', [budget(500)], steady(450));
    const coffee = facts('coffee', [budget(null)], steady(8));
    const sofa = facts(
      'sofa',
      [budget(null)],
      [...steady(0, 20), 900, 0, 0, 0],
    );
    expect(suggest([food, coffee, sofa])).toEqual([]);
    const fresh = facts('new', [budget(null)], [300, 300]);
    expect(suggest([fresh], '2026-10')).toEqual([]);
  });

  it('offers a yearly one for what comes back every year', () => {
    const year = [0, 0, 310, 0, 0, 0, 0, 0, 290, 0, 0, 0];
    const insurance = facts('ins', [budget(null)], [...year, ...year]);
    expect(suggest([insurance])).toMatchObject([
      { kind: 'budget-new', period: 'YEARLY', amount: 600, typical: 600 },
    ]);
  });

  it('counts a group once: by the group, or by its budgeted parts', () => {
    const group = facts('food', [budget(null)], steady(500));
    const shop = facts('shop', [budget(null)], steady(400), 'food');
    const out = facts('out', [budget(null)], steady(100), 'food');
    const ids = (list: BudgetFacts[]) => suggest(list).map((s) => s.categoryId);
    expect(ids([group, shop, out])).toEqual(['food']);
    expect(ids([group, shop, { ...out, timeline: [budget(100)] }])).toEqual([
      'shop',
    ]);
    expect(ids([{ ...group, timeline: [budget(500)] }, shop, out])).toEqual([]);
  });

  it('raises one that is over month after month', () => {
    const spent = [430, 390, 440, 460, 425, 450];
    expect(suggest([facts('food', [budget(380)], spent)])).toMatchObject([
      { kind: 'budget-raise', amount: 450, current: 380, count: 5, months: 6 },
    ]);
    // Twice in six months is life
    const once = [350, 360, 460, 340, 450, 350];
    expect(suggest([facts('food', [budget(380)], once)])).toEqual([]);
  });

  it('lowers one that is never nearly used, to the highest month', () => {
    const spent = [90, 110, 80, 120, 100, 95];
    expect(suggest([facts('fun', [budget(250)], spent)])).toMatchObject([
      { kind: 'budget-lower', amount: 120, current: 250 },
    ]);
    const mostly = [90, 110, 80, 240, 100, 95];
    expect(suggest([facts('fun', [budget(250)], mostly)])).toEqual([]);
  });

  it('gives a changed budget three months, and respects a planned one', () => {
    const spent = steady(450);
    const changed = [budget(300, { until: '2026-09' }), budget(350)];
    expect(suggest([facts('food', changed, spent)])).toEqual([]);
    const settled = [budget(300, { until: '2026-08' }), budget(350)];
    expect(suggest([facts('food', settled, spent)])).toMatchObject([
      { kind: 'budget-raise', amount: 450, count: 3, months: 3 },
    ]);
    const planned = [budget(350, { until: '2026-12' }), budget(400)];
    expect(suggest([facts('food', planned, spent)])).toEqual([]);
  });

  it('lets a rolling budget save up, and raises it when it cannot keep up', () => {
    const rolling = [budget(100, { rolloverFrom: '2025-01' })];
    expect(
      suggest([facts('car', rolling, [0, 0, 20, 0, 0, 10])], '2026-01'),
    ).toEqual([]);
    expect(
      suggest([facts('car', rolling, [0, 400, 0, 90, 350, 0])], '2026-06'),
    ).toMatchObject([{ kind: 'budget-raise', amount: 140, current: 100 }]);
  });

  it('turns a monthly budget on a yearly bill into a yearly one', () => {
    const bill = [0, 0, 0, 480, 0, 0, 0, 0, 0, 0, 0, 0];
    expect(
      suggest([facts('ins', [budget(40)], bill)], '2025-12'),
    ).toMatchObject([
      { kind: 'budget-yearly', period: 'YEARLY', amount: 500, current: 40 },
    ]);
  });

  it('compares a yearly budget with twelve months, never fewer', () => {
    const trips = [budget(1000, { period: 'YEARLY' })];
    const spent = [0, 600, 0, 0, 0, 0, 0, 700, 0, 0, 0, 0];
    expect(suggest([facts('trips', trips, spent)], '2025-12')).toMatchObject([
      { kind: 'budget-raise', period: 'YEARLY', amount: 1300 },
    ]);
    expect(suggest([facts('trips', trips, spent)], '2026-02')).toEqual([]);
  });
});

describe('roundUp', () => {
  it.each([
    [12.2, 15],
    [50, 50],
    [131, 140],
    [401, 425],
    [1001, 1050],
  ])('%d becomes %d', (from, to) => expect(roundUp(from)).toBe(to));
});
