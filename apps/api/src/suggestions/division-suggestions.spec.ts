import { RuleEvaluatorService } from '../rules/rule-evaluator.service';
import { CategorizationRule, Transaction } from '../generated/client';
import {
  DividedEntry,
  DividingFacts,
  recipeOf,
  reviewDivisions,
  suggestDivisions,
} from './division-suggestions';
import { Entry } from './history';
import { entry, household, monthly } from './suggestion-fixtures';

const evaluator = new RuleEvaluatorService();
const matches = (conditionsJson: string, e: Entry) =>
  evaluator.matches(
    e as unknown as Transaction,
    { conditionsJson } as CategorizationRule,
  );

const divided = (
  day: string,
  text: string,
  parts: Record<string, number>,
  over: Partial<DividedEntry> = {},
): DividedEntry => ({
  ...entry(
    day,
    Math.round(Object.values(parts).reduce((s, a) => s + a, 0) * 100) / 100,
    text,
  ),
  split: true,
  parts: Object.entries(parts).map(([categoryId, amount]) => ({
    amount,
    categoryId,
    costObjectId: null,
    description: null,
  })),
  dividedBy: null,
  createdAt: new Date(`${day}T12:00:00.000Z`),
  ...over,
});
const whole = (e: Entry): DividedEntry => ({
  ...e,
  parts: [],
  dividedBy: null,
  createdAt: e.date,
});
const TELCO = 'RECIBO TELCO CASA REF 00482';
const bills = (n: number, from = '2026-01') =>
  monthly(from, n, (m, i) =>
    divided(`${m}-05`, TELCO, { mobile: -30, internet: -35 - i }),
  ) as DividedEntry[];
const said = (parts: { kind: string; value: number | null }[] | null) =>
  parts?.map((p) => (p.value === null ? p.kind : `${p.kind} ${p.value}`));

describe('recipeOf', () => {
  it('sees what is fixed and what takes the rest', () => {
    expect(said(recipeOf(bills(3)))).toEqual(['AMOUNT 30', 'REST']);
  });

  it('sees percentages, also when they were rounded by hand', () => {
    const rows = [
      divided('2026-03-01', 'SHOP', { food: -34.62, cleaning: -8.65 }),
      divided('2026-02-01', 'SHOP', { food: -80, cleaning: -20 }),
      divided('2026-01-01', 'SHOP', { food: -10.41, cleaning: -2.6 }),
    ];
    // Both are percentages, so the larger takes the rest
    expect(said(recipeOf(rows))).toEqual(['REST', 'PERCENT 20']);
  });

  it('lets the largest take the rest when nothing varies', () => {
    const rows = ['2026-03-01', '2026-02-01', '2026-01-01'].map((d) =>
      divided(d, 'GYM', { sport: -20, fees: -5 }),
    );
    expect(said(recipeOf(rows))).toEqual(['REST', 'AMOUNT 5']);
  });

  it('finds none in divisions that have nothing in common', () => {
    const rows = [
      divided('2026-03-01', 'SHOP', { food: -30, home: -11, fun: -7 }),
      divided('2026-02-01', 'SHOP', { food: -42, home: -3, fun: -20 }),
      divided('2026-01-01', 'SHOP', { food: -13, home: -25, fun: -1 }),
    ];
    expect(recipeOf(rows)).toBeNull();
    expect(
      recipeOf([rows[0], divided('2026-02-01', 'SHOP', { food: -3, x: -4 })]),
    ).toBeNull();
  });
});

describe('suggestDivisions', () => {
  const others = household().map(whole);

  it('offers a rule after dividing the same bill alike three times', () => {
    expect(suggestDivisions([...others, ...bills(2)], [], matches)).toEqual([]);
    const [found, ...more] = suggestDivisions(
      [...others, ...bills(3)],
      [],
      matches,
    );
    expect(more).toEqual([]);
    expect(found).toMatchObject({ kind: 'rule-divide', text: 'recibo telco' });
    expect([found.agree, found.total]).toEqual([3, 3]);
    expect(said(found.parts)).toEqual(['AMOUNT 30', 'REST']);
  });

  it('looks at what they do now, not at how they began', () => {
    const before = monthly('2025-06', 3, (m) =>
      whole(entry(`${m}-05`, -60, TELCO, 'internet')),
    ) as DividedEntry[];
    expect(
      suggestDivisions([...others, ...before, ...bills(4)], [], matches),
    ).toMatchObject([{ agree: 4, total: 4 }]);
  });

  it('does not when they divide only some of them', () => {
    const rest = monthly('2026-01', 4, (m) => [
      whole(entry(`${m}-12`, -20, TELCO, 'mobile')),
      whole(entry(`${m}-22`, -20, TELCO, 'mobile')),
    ]) as DividedEntry[];
    expect(
      suggestDivisions([...others, ...rest, ...bills(4)], [], matches),
    ).toEqual([]);
  });

  it('does not repeat a rule, nor one that was turned down', () => {
    const all = [...others, ...bills(4)];
    const [{ conditionsJson, parts }] = suggestDivisions(all, [], matches);
    const rule: DividingFacts = {
      id: 'r',
      enabled: true,
      mode: 'SUGGEST',
      conditionsJson,
      parts,
      createdAt: new Date('2026-05-01'),
      changedAt: null,
    };
    expect(suggestDivisions(all, [rule], matches)).toEqual([]);
    expect(
      suggestDivisions(all, [{ ...rule, enabled: false }], matches),
    ).toEqual([]);
    // The wider and the narrower words are the same offer to the user
    expect(
      suggestDivisions(all, [], matches, (s) => s.text === 'recibo telco'),
    ).toEqual([]);
  });

  it('leaves out what a rule divided', () => {
    const byRule = bills(4).map((b) => ({ ...b, dividedBy: 'r' }));
    expect(suggestDivisions([...others, ...byRule], [], matches)).toEqual([]);
  });
});

describe('reviewDivisions', () => {
  const rule: DividingFacts = {
    id: 'r',
    enabled: true,
    mode: 'AUTO_APPLY',
    conditionsJson: JSON.stringify({
      operator: 'AND',
      conditions: [
        { field: 'description', operator: 'contains', value: 'telco' },
      ],
    }),
    parts: recipeOf(bills(3))!,
    createdAt: new Date('2026-04-01'),
    changedAt: null,
  };
  const dearer = [
    divided('2026-06-05', TELCO, { mobile: -34, internet: -41 }),
    divided('2026-05-05', TELCO, { mobile: -34, internet: -39 }),
  ];

  it('offers the new amount once they changed it twice in a row', () => {
    const [change, ...more] = reviewDivisions(
      [...bills(3), ...dearer],
      [rule],
      matches,
    );
    expect(more).toEqual([]);
    expect(change).toMatchObject({ kind: 'rule-parts', ruleId: 'r' });
    expect(said(change.parts)).toEqual(['AMOUNT 34', 'REST']);
  });

  it('waits when it was only once, or before the rule changed', () => {
    expect(reviewDivisions([dearer[0]], [rule], matches)).toEqual([]);
    expect(
      reviewDivisions(
        [dearer[0], { ...dearer[1], dividedBy: 'r' }],
        [rule],
        matches,
      ),
    ).toEqual([]);
    expect(
      reviewDivisions(
        dearer,
        [{ ...rule, changedAt: new Date('2026-06-01') }],
        matches,
      ),
    ).toEqual([]);
  });

  it('is content with what the rule would say as well', () => {
    const same = bills(2, '2026-05');
    expect(reviewDivisions(same, [rule], matches)).toEqual([]);
  });
});
