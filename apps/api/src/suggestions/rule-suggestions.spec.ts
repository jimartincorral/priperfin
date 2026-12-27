import { RuleEvaluatorService } from '../rules/rule-evaluator.service';
import { CategorizationRule, Transaction } from '../generated/client';
import { Entry } from './history';
import {
  conditionsKey,
  reviewRules,
  RuleFacts,
  suggestNewRules,
} from './rule-suggestions';
import { entry, household, monthly } from './suggestion-fixtures';

const evaluator = new RuleEvaluatorService();
const matches = (conditionsJson: string, e: Entry) =>
  evaluator.matches(
    { ...e, merchantCategoryCode: e.mcc } as unknown as Transaction,
    { conditionsJson } as CategorizationRule,
  );
const now = new Date('2026-12-27T00:00:00.000Z');

const contains = (value: string) =>
  JSON.stringify({
    operator: 'AND',
    conditions: [
      {
        field: 'description',
        operator: 'contains',
        value,
        caseSensitive: false,
      },
    ],
  });
const rule = (over: Partial<RuleFacts> = {}): RuleFacts => ({
  id: 'r1',
  enabled: true,
  categoryId: 'food',
  mode: 'AUTO_APPLY',
  conditionsJson: contains('mercadona'),
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  lastMatched: new Date('2026-12-09T00:00:00.000Z'),
  changedAt: null,
  ...over,
});

describe('suggestNewRules', () => {
  it('offers a rule for every payee that always gets the same category', () => {
    const found = suggestNewRules(household(), [], matches);
    expect(found.map((s) => [s.text, s.categoryId, s.agree, s.total])).toEqual(
      expect.arrayContaining([
        ['mercadona', 'food', 24, 24],
        ['consum valencia', 'food', 12, 12],
        ['repsol autovia', 'car', 12, 12],
        ['nomina acme', 'salary', 12, 12],
      ]),
    );
    const texts = found.map((s) => s.text).join(' ');
    expect(texts).not.toMatch(/amazon|compra|tarj/);
  });

  it('does not repeat what a rule already covers, or one switched off', () => {
    const texts = (rules: RuleFacts[]) =>
      suggestNewRules(household(), rules, matches).map((s) => s.text);
    expect(texts([])).toContain('mercadona');
    expect(texts([rule()])).not.toContain('mercadona');
    expect(texts([rule({ enabled: false })])).not.toContain('mercadona');
  });

  it('prefers one rule for a kind of shop over one for each shop', () => {
    const shops = ['Repsol', 'Cepsa'];
    const entries = monthly('2026-01', 12, (m) =>
      shops.map((s) => entry(`${m}-05`, -40, s, 'car', { mcc: '5541' })),
    );
    expect(suggestNewRules(entries, [], matches)).toMatchObject([
      { field: 'mcc', text: '5541', categoryId: 'car', agree: 24 },
    ]);
    // Turned down, each shop can still have its own
    const others = suggestNewRules(
      entries,
      [],
      matches,
      (s) => s.field === 'mcc',
    );
    expect(others.map((s) => s.text).sort()).toEqual(['cepsa', 'repsol']);
  });

  it('checks the rule itself, not only the words it was found by', () => {
    // "contains cafe sol" also selects the other one, which goes elsewhere
    const entries = monthly('2026-01', 8, (m) => [
      entry(`${m}-05`, -12, 'Cafe Sol', 'fun'),
      entry(`${m}-07`, -30, 'Super Cafe Solana', 'food'),
    ]);
    const texts = suggestNewRules(entries, [], matches).map((s) => s.text);
    expect(texts).toEqual(['super cafe']);
  });

  it('needs five choices, over more than one month', () => {
    const four = monthly('2026-01', 4, (m) =>
      entry(`${m}-05`, -12, 'Netflix', 'fun'),
    );
    expect(suggestNewRules(four, [], matches)).toEqual([]);
    const oneTrip = [1, 2, 3, 4, 5, 6].map((d) =>
      entry(`2026-08-0${d}`, -12, 'Bar Playa', 'fun'),
    );
    expect(suggestNewRules(oneTrip, [], matches)).toEqual([]);
  });
});

describe('reviewRules', () => {
  const matched = (categories: string[], over: Partial<Entry> = {}) =>
    monthly('2026-01', categories.length, (m, i) =>
      entry(`${m}-10`, -20, 'Mercadona', categories[i], {
        ruleId: 'r1',
        ...over,
      }),
    );
  const review = (entries: Entry[], over: Partial<RuleFacts> = {}) =>
    reviewRules(entries, [rule(over)], now);

  it('notices that its transactions keep being moved to one category', () => {
    expect(
      review(matched(['food', 'food', 'home', 'home', 'home', 'home'])),
    ).toEqual([
      {
        kind: 'rule-category',
        ruleId: 'r1',
        categoryId: 'home',
        agree: 4,
        total: 6,
      },
    ]);
  });

  it('notices that they are moved to different ones', () => {
    expect(
      review(matched(['food', 'home', 'fun', 'car', 'home'])),
    ).toMatchObject([{ kind: 'rule-corrected', agree: 4, total: 5 }]);
  });

  it('forgives corrections that have stopped, and those before a change', () => {
    expect(review(matched(['home', 'home', 'home', 'food', 'food']))).toEqual(
      [],
    );
    expect(
      review(matched(['home', 'home', 'home', 'home']), {
        changedAt: new Date('2026-06-01T00:00:00.000Z'),
      }),
    ).toEqual([]);
  });

  it('offers to make a rule automatic once it is always accepted', () => {
    const accepted = matched(Array(7).fill('food'));
    expect(review(accepted, { mode: 'SUGGEST' })).toMatchObject([
      { kind: 'rule-automatic', agree: 7, total: 7 },
    ]);
    expect(review(accepted)).toEqual([]);
  });

  it('points out a rule nothing has matched for over a year', () => {
    const long = new Date('2025-06-01T00:00:00.000Z');
    expect(review([], { createdAt: long, lastMatched: null })).toMatchObject([
      { kind: 'rule-unused' },
    ]);
    // An insurance bill once a year
    expect(
      review([], {
        createdAt: long,
        lastMatched: new Date('2025-12-30T00:00:00.000Z'),
      }),
    ).toEqual([]);
    expect(review([], { createdAt: long, enabled: false })).toEqual([]);
  });
});

describe('conditionsKey', () => {
  it('ignores order and capitals', () => {
    const a = { field: 'amount', operator: 'equals', value: 5 };
    const b = { field: 'description', operator: 'contains', value: 'Netflix' };
    const c = { ...b, value: 'NETFLIX' };
    expect(conditionsKey(JSON.stringify({ conditions: [a, b] }))).toBe(
      conditionsKey(JSON.stringify({ conditions: [c, a] })),
    );
  });
});
