import { divide, dueDay, GoalFacts } from './savings-division';

const goal = (id: string, over: Partial<GoalFacts> = {}): GoalFacts => ({
  id,
  name: id,
  targetAmount: 1000,
  savedAmount: 0,
  startDate: new Date('2026-01-31'),
  targetDate: new Date('2027-06-01'),
  isEvergreen: false,
  targetMonths: null,
  ...over,
});
const amounts = (goals: GoalFacts[], available: number) =>
  divide(goals, available)?.shares.map((s) => [s.goalId, s.amount]);

describe('dueDay', () => {
  it('is the target date, or none', () => {
    expect(dueDay(goal('a'))).toBe('2027-06-01');
    expect(dueDay(goal('a', { targetDate: null }))).toBeNull();
  });

  it('is so many months after an evergreen goal starts, twelve by default', () => {
    const evergreen = { isEvergreen: true, targetDate: null };
    expect(dueDay(goal('a', { ...evergreen, targetMonths: 6 }))).toBe(
      '2026-07-31',
    );
    expect(dueDay(goal('a', evergreen))).toBe('2027-01-31');
    expect(dueDay(goal('a', { ...evergreen, targetMonths: 1 }))).toBe(
      '2026-02-28',
    );
  });
});

describe('divide', () => {
  const late = goal('late', { targetDate: new Date('2028-01-01') });
  const soon = goal('soon', { savedAmount: 700 });
  const someday = goal('someday', { targetDate: null });

  it('fills the nearest date first, then the next, and those without last', () => {
    expect(amounts([someday, late, soon], 500)).toEqual([
      ['soon', 300],
      ['late', 200],
      ['someday', 0],
    ]);
  });

  it('says what is left once every goal is full', () => {
    expect(divide([soon], 450.5)).toMatchObject({ left: 150.5 });
    expect(divide([soon], 100)).toMatchObject({ left: 0 });
  });

  it('leaves full goals out', () => {
    expect(amounts([goal('full', { savedAmount: 1000 }), late], 10)).toEqual([
      ['late', 10],
    ]);
    expect(divide([goal('full', { savedAmount: 1200 })], 10)).toBeNull();
  });

  it('has nothing to say about small change, or money that is missing', () => {
    expect(divide([late], 0.99)).toBeNull();
    expect(divide([late], -200)).toBeNull();
  });

  it('counts in cents', () => {
    const odd = [
      goal('a', { targetAmount: 0.3, savedAmount: 0.1 }),
      goal('b', { targetDate: new Date('2029-01-01') }),
    ];
    expect(amounts(odd, 1.1)).toEqual([
      ['a', 0.2],
      ['b', 0.9],
    ]);
  });
});
