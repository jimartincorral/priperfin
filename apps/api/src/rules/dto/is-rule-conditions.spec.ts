import { isRuleConditions } from './is-rule-conditions';

const condition = { field: 'description', operator: 'contains', value: 'sol' };
const group = (...conditions: unknown[]) => ({ operator: 'AND', conditions });
const check = (value: unknown) => isRuleConditions(JSON.stringify(value));

describe('the conditions of a rule', () => {
  it('takes what the rule editor makes', () => {
    expect(check(group(condition))).toBe(true);
    expect(
      check(
        group(
          { field: 'amount', operator: 'between', value: { min: 1, max: 2 } },
          { field: 'mcc', operator: 'equals', value: '0742' },
          { operator: 'OR', conditions: [condition, condition] },
        ),
      ),
    ).toBe(true);
    expect(check(group())).toBe(true);
  });

  it.each([
    ['no JSON', 'nope'],
    ['nothing', ''],
    ['a number', '5'],
    ['null', 'null'],
    ['a list', '[]'],
    ['no operator', '{"conditions":[]}'],
    ['no conditions', '{"operator":"AND"}'],
    ['a condition that is none', '{"operator":"AND","conditions":[5]}'],
    ['one without a field', '{"operator":"AND","conditions":[{"value":"x"}]}'],
  ])('refuses %s', (_, text) => {
    expect(isRuleConditions(text)).toBe(false);
  });

  it('refuses what is no text, and groups without end', () => {
    expect(isRuleConditions({ operator: 'AND', conditions: [] })).toBe(false);
    let deep: unknown = condition;
    for (let i = 0; i < 50; i++) deep = group(deep);
    expect(check(deep)).toBe(false);
  });
});
