import { divide, problemOf, refit, RulePartFacts, usualFor } from './division';

const part = (
  kind: RulePartFacts['kind'],
  value: number | null,
  categoryId: string,
): RulePartFacts => ({
  kind,
  value,
  categoryId,
  costObjectId: null,
  description: null,
});
const bill = [part('AMOUNT', 30, 'mobile'), part('REST', null, 'internet')];
const shop = [part('PERCENT', 20, 'cleaning'), part('REST', null, 'food')];
const amounts = (parts: RulePartFacts[], amount: number) =>
  divide(parts, amount)?.map((s) => s.amount) ?? null;

describe('divide', () => {
  it('gives the fixed part its amount and the rest what is left', () => {
    expect(amounts(bill, -65)).toEqual([-30, -35]);
    expect(amounts(bill, -68.4)).toEqual([-30, -38.4]);
    // Income is divided the same way
    expect(amounts(bill, 65)).toEqual([30, 35]);
  });

  it('always adds up to the payment, whatever the rounding', () => {
    const thirds = [
      part('PERCENT', 33.33, 'a'),
      part('PERCENT', 33.33, 'b'),
      part('REST', null, 'c'),
    ];
    for (let cents = 100; cents < 3000; cents += 7) {
      const parts = amounts(thirds, -cents / 100)!;
      const sum = parts.reduce((s, a) => s + Math.round(a * 100), 0);
      expect(sum).toBe(-cents);
    }
    expect(amounts(shop, -43.27)).toEqual([-8.65, -34.62]);
  });

  it('leaves whole what the fixed amounts use up', () => {
    expect(divide(bill, -30)).toBeNull();
    expect(divide(bill, -12)).toBeNull();
    // Less than a cent for a part is nothing
    expect(divide([part('PERCENT', 1, 'a'), bill[1]], -0.2)).toBeNull();
  });
});

describe('problemOf', () => {
  it('wants one part to take the rest, and something left for it', () => {
    expect(problemOf(bill)).toBeNull();
    expect(problemOf(shop)).toBeNull();
    expect(problemOf([bill[1]])).toMatch(/at least two/);
    expect(problemOf([bill[0], bill[0]])).toMatch(/Exactly one/);
    expect(problemOf([bill[1], bill[1]])).toMatch(/Exactly one/);
    expect(problemOf([part('AMOUNT', 0, 'a'), bill[1]])).toMatch(/more than/);
    expect(problemOf([part('PERCENT', null, 'a'), bill[1]])).toMatch(
      /more than/,
    );
    expect(
      problemOf([
        part('PERCENT', 60, 'a'),
        part('PERCENT', 40, 'b'),
        part('REST', null, 'c'),
      ]),
    ).toMatch(/leave something/);
  });
});

describe('usualFor', () => {
  const last = [-65, -64, -68, -65, -66];

  it('knows a bill of another size from the usual one', () => {
    const usual = usualFor(bill, last, last);
    expect(usual.amount).toBe(-65);
    expect(usual.has(-75)).toBe(true);
    expect(usual.has(-140)).toBe(false);
    expect(usual.has(-31)).toBe(false);
    // Money back
    expect(usual.has(65)).toBe(false);
  });

  it('does not ask again about a size that was divided before', () => {
    expect(usualFor(bill, [-140, ...last], last).has(-138)).toBe(false);
    expect(usualFor(bill, [-140, ...last], [-140, ...last]).has(-138)).toBe(
      true,
    );
  });

  it('is easier with percentages, where every part grows alike', () => {
    const shopping = [-40, -35, -60, -42];
    expect(usualFor(shop, shopping, []).has(-110)).toBe(true);
    expect(usualFor(shop, shopping, []).has(-300)).toBe(false);
  });

  it('takes the first one as it comes', () => {
    const usual = usualFor(bill, [], []);
    expect(usual.amount).toBeNull();
    expect(usual.has(-9000)).toBe(true);
  });
});

describe('refit', () => {
  const splits = [
    { amount: -30, categoryId: 'a', costObjectId: null, description: null },
    { amount: -35, categoryId: 'b', costObjectId: null, description: 'x' },
  ];

  it('divides again as the rule says', () => {
    expect(refit(splits, -70, bill)!.map((s) => s.amount)).toEqual([-30, -40]);
  });

  it('puts the difference in the largest part of one divided by hand', () => {
    expect(refit(splits, -66.5, null)).toEqual([
      splits[0],
      { ...splits[1], amount: -36.5 },
    ]);
    expect(refit(splits, -65, null)).toBe(splits);
  });

  it('gives up when that leaves nothing', () => {
    expect(refit(splits, -30, null)).toBeNull();
    expect(refit(splits, 65, null)).toBeNull();
    // Too small for the rule, but not for the user's own parts
    expect(refit(splits, -20, bill)).toBeNull();
  });
});
