import { buildMessage, ValidateBy, ValidationOptions } from 'class-validator';

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Groups can hold groups; nobody needs them deeper than this. */
const DEEPEST = 10;

function isGroup(value: unknown, depth = 1): boolean {
  return (
    isObject(value) &&
    (value.operator === 'AND' || value.operator === 'OR') &&
    Array.isArray(value.conditions) &&
    depth <= DEEPEST &&
    value.conditions.every((item) =>
      isObject(item) && 'conditions' in item
        ? isGroup(item, depth + 1)
        : isCondition(item),
    )
  );
}

const isCondition = (value: unknown): boolean =>
  isObject(value) &&
  typeof value.field === 'string' &&
  typeof value.operator === 'string';

/** Whether text is what RuleEvaluatorService can read: see RuleConditions. */
export function isRuleConditions(text: unknown): boolean {
  if (typeof text !== 'string') return false;
  try {
    return isGroup(JSON.parse(text));
  } catch {
    return false;
  }
}

export const IsRuleConditions = (options?: ValidationOptions) =>
  ValidateBy(
    {
      name: 'isRuleConditions',
      validator: {
        validate: isRuleConditions,
        defaultMessage: buildMessage(
          (each) => `${each}$property must be the conditions of a rule`,
          options,
        ),
      },
    },
    options,
  );
