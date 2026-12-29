import { addMonths } from '../budgets/budget-engine';
import {
  enough,
  forecast,
  missed,
  type PacedGoal,
  paceOf,
  type Savings,
} from './savings-pace';

const today = '2026-12-15';

describe('paceOf', () => {
  /** One amount on the 5th of each month, ending with last month. */
  const monthly = (...amounts: number[]) =>
    amounts.map((amount, i) => ({
      day: `${addMonths('2026-12', i - amounts.length)}-05`,
      amount,
    }));

  it('is the average of the last six complete months', () => {
    const pace = paceOf(
      monthly(9000, 9000, 100, 200, 300, 400, 500, 600),
      [],
      today,
    );
    expect(pace.monthly).toBe(350);
    expect(pace.months.map((m) => m.month)).toEqual([
      '2026-06',
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
    ]);
  });

  it('leaves this month out, and says what came in it', () => {
    const moves = [
      ...monthly(1, 100, 100, 100),
      { day: '2026-12-02', amount: 250 },
      { day: '2026-12-20', amount: 999 },
    ];
    expect(paceOf(moves, [], today)).toMatchObject({
      monthly: 100,
      soFar: 250,
    });
  });

  it('counts a month in which nothing came', () => {
    const moves = [
      { day: '2026-05-01', amount: 50 },
      { day: '2026-08-10', amount: 600 },
    ];
    expect(paceOf(moves, [], today).monthly).toBe(100);
  });

  describe('what was exceptional', () => {
    const saved = monthly(1, 200, 200, 200, 200, 200, 200);

    it('is left out whole when it was paid from the savings', () => {
      const pace = paceOf(
        [...saved, { day: '2026-09-20', amount: -900 }],
        [],
        today,
        [{ day: '2026-09-20', amount: -900, direct: true }],
      );
      expect(pace).toMatchObject({
        monthly: 200,
        exceptional: { out: 900, in: 0 },
      });
    });

    it('may have left the savings before it was paid from elsewhere', () => {
      const pace = paceOf(
        [...saved, { day: '2026-08-30', amount: -700 }],
        [],
        today,
        [{ day: '2026-09-02', amount: -900, direct: false }],
      );
      expect(pace).toMatchObject({
        monthly: 200,
        exceptional: { out: 700, in: 0 },
      });
    });

    it('takes nothing off when no more than usual moved', () => {
      const usual = [
        ...saved,
        ...monthly(-50, -50, -50, -50, -50, -50).map((m) => ({
          ...m,
          day: m.day.replace('-05', '-25'),
        })),
      ];
      const pace = paceOf(usual, [], today, [
        { day: '2026-09-02', amount: -900, direct: false },
        // Received, and never put in the savings
        { day: '2026-10-02', amount: 5000, direct: false },
      ]);
      expect(pace).toMatchObject({
        monthly: 150,
        exceptional: { out: 0, in: 0 },
      });
    });

    it('is no saving either when it came in', () => {
      const pace = paceOf(
        [...saved, { day: '2026-10-03', amount: 5000 }],
        [],
        today,
        [{ day: '2026-09-28', amount: 5000, direct: false }],
      );
      expect(pace).toMatchObject({
        monthly: 200,
        exceptional: { out: 0, in: 5000 },
      });
      // And says nothing about the day money usually arrives
      expect(pace.arrivedBy(4)).toBe(0);
      expect(pace.arrivedBy(5)).toBe(1);
    });

    it('is left out of this month too', () => {
      const pace = paceOf(
        [
          ...saved,
          { day: '2026-12-02', amount: 200 },
          { day: '2026-12-10', amount: -900 },
        ],
        [],
        today,
        [{ day: '2026-12-10', amount: -900, direct: true }],
      );
      expect(pace.soFar).toBe(200);
      // Which is not one of the months it is the average of
      expect(pace.exceptional.out).toBe(0);
    });
  });

  it('takes off what was taken out', () => {
    const pace = paceOf(monthly(1, 300, -600, 300), [], today);
    expect(pace.monthly).toBe(0);
    expect(paceOf(monthly(1, 0, -90, 0), [], today).monthly).toBe(-30);
  });

  it('needs three complete months, and the first one recorded is none', () => {
    expect(paceOf(monthly(500, 100, 100), [], today)).toMatchObject({
      monthly: null,
      knownFrom: '2027-01',
    });
    expect(paceOf(monthly(500, 100, 100, 100), [], today)).toMatchObject({
      monthly: 100,
      knownFrom: '2026-12',
    });
  });

  it('knows nothing of savings that never moved', () => {
    expect(paceOf([], [], today)).toMatchObject({
      monthly: null,
      months: [],
      knownFrom: null,
    });
  });

  it('does not count money moved from one savings account to another', () => {
    const moves = [
      ...monthly(1, 100, 100, 100),
      { day: '2026-10-07', amount: -4000 },
      { day: '2026-10-07', amount: 4000 },
    ];
    const pace = paceOf(moves, [{ day: '2026-10-07', amount: 4000 }], today);
    expect(pace).toMatchObject({ monthly: 100, forGoals: 0 });
  });

  describe('when a goal was paid', () => {
    it('does not take that for saving less', () => {
      const moves = [
        ...monthly(1, 100, 100, 100),
        { day: '2026-11-20', amount: -600 },
      ];
      const spent = [{ day: '2026-11-21', amount: 600 }];
      const pace = paceOf(moves, spent, today);
      expect(pace).toMatchObject({ monthly: 100, forGoals: 600 });
    });

    it('also finds what left the month before', () => {
      const moves = [
        ...monthly(1, 100, 100, 100),
        { day: '2026-11-30', amount: -600 },
      ];
      const spent = [{ day: '2026-12-01', amount: 600 }];
      expect(paceOf(moves, spent, today).monthly).toBe(100);
    });

    it('never adds back more than was taken out', () => {
      const moves = [
        ...monthly(1, 100, 100, 100),
        { day: '2026-11-20', amount: -30 },
      ];
      const spent = [{ day: '2026-11-21', amount: 600 }];
      expect(paceOf(moves, spent, today)).toMatchObject({
        monthly: 100,
        forGoals: 30,
      });
    });
  });

  it('knows when in a month the money comes', () => {
    const { arrivedBy } = paceOf(
      ['2026-08', '2026-09', '2026-10', '2026-11'].flatMap((month) => [
        { day: `${month}-02`, amount: 300 },
        { day: `${month}-25`, amount: 100 },
      ]),
      [],
      today,
    );
    expect([1, 2, 24, 25, 31].map(arrivedBy)).toEqual([0, 0.75, 0.75, 1, 1]);
  });
});

const goal = (id: string, over: Partial<PacedGoal> = {}): PacedGoal => ({
  id,
  name: id,
  targetAmount: 1000,
  savedAmount: 0,
  startDate: new Date('2026-01-01'),
  targetDate: new Date('2027-06-15'),
  isEvergreen: false,
  targetMonths: null,
  pays: null,
  settled: false,
  ...over,
});
const on = (day: string) => ({ targetDate: new Date(day) });
const saving = (monthly: number, over: Partial<Savings> = {}): Savings => ({
  unassigned: 0,
  monthly,
  // This month's money has come, so the next is next month's
  soFar: monthly,
  // All of it on the first
  arrivedBy: () => 1,
  ...over,
});

describe('forecast', () => {
  const months = (goals: PacedGoal[], savings: Savings) =>
    Object.fromEntries(
      forecast(goals, savings, today).map((f) => [f.goalId, f.full]),
    );

  it('fills the nearest date first, then the next', () => {
    const goals = [
      goal('later', on('2028-01-01')),
      goal('sooner', on('2027-06-01')),
    ];
    expect(months(goals, saving(250))).toEqual({
      sooner: '2027-04',
      later: '2027-08',
    });
  });

  it('starts with what no goal has yet', () => {
    expect(months([goal('a')], saving(250, { unassigned: 500 }))).toEqual({
      a: '2027-02',
    });
    expect(months([goal('a')], saving(250, { unassigned: 1000 }))).toEqual({
      a: '2026-12',
    });
  });

  it('says which only have to be given what no goal has yet', () => {
    const goals = [
      goal('late', on('2026-10-01')),
      goal('next', on('2027-02-01')),
      goal('last'),
    ];
    const found = forecast(goals, saving(250, { unassigned: 2400 }), today);
    expect(found.map((f) => f.ready)).toEqual([true, true, false]);
    // Its date has passed, but the money for it is there
    expect(found[0].late).toBe(2);
    expect(found.map((f) => missed(f, true))).toEqual([false, false, false]);
    // What is still to come this month is not there yet
    const [f] = forecast([goal('a')], saving(1000, { soFar: 0 }), today);
    expect(f).toMatchObject({ ready: false, full: '2026-12' });
  });

  it('first makes up for goals that hold more than there is', () => {
    expect(months([goal('a')], saving(250, { unassigned: -500 }))).toEqual({
      a: '2027-06',
    });
  });

  it('expects the rest of this month when it has not come yet', () => {
    const savings = saving(500, { soFar: 100, unassigned: 100 });
    expect(months([goal('a')], savings)).toEqual({ a: '2027-01' });
  });

  it('says how many months late', () => {
    const [f] = forecast([goal('a', on('2027-02-10'))], saving(200), today);
    expect(f).toMatchObject({ full: '2027-05', late: 3, short: 0 });
    expect(missed(f, true)).toBe(true);
    const [ok] = forecast([goal('a', on('2027-05-01'))], saving(200), today);
    expect(ok).toMatchObject({ full: '2027-05', late: 0 });
    expect(missed(ok, true)).toBe(false);
  });

  it('has no date for a goal that never fills', () => {
    const [f] = forecast([goal('a')], saving(-50), today);
    expect(f).toMatchObject({ full: null });
    expect(missed(f, true)).toBe(true);
    expect(missed(f, false)).toBe(false);
  });

  it('leaves out what is full, and what has no more to pay', () => {
    const goals = [
      goal('full', { savedAmount: 1000 }),
      goal('paid', { settled: true, pays: { every: null } }),
    ];
    expect(forecast(goals, saving(100), today)).toEqual([]);
  });

  it('never calls one that is always kept full late', () => {
    const reserve = goal('reserve', {
      isEvergreen: true,
      targetDate: null,
      targetMonths: 3,
    });
    const [f] = forecast([reserve], saving(100), today);
    expect(f).toMatchObject({ full: '2027-10', late: 0 });
  });

  it('puts one without a date last', () => {
    const goals = [goal('any', { targetDate: null }), goal('dated')];
    expect(months(goals, saving(500))).toEqual({
      dated: '2027-02',
      any: '2027-04',
    });
  });

  describe('for a payment on a fixed day', () => {
    const last = (over: Partial<PacedGoal> = {}) =>
      goal('car', { ...on('2027-03-10'), pays: { every: null }, ...over });

    it('says what is missing on that day', () => {
      const [f] = forecast([last()], saving(200), today);
      expect(f).toMatchObject({ full: null, short: 400, late: 0 });
      expect(missed(f, true)).toBe(true);
    });

    it('counts only what has come by that day', () => {
      const end = { arrivedBy: (day: number) => (day >= 28 ? 1 : 0) };
      const [f] = forecast([last()], saving(400, end), today);
      expect(f).toMatchObject({ full: null, short: 200 });
      const [ok] = forecast([last()], saving(400), today);
      expect(ok).toMatchObject({ full: '2027-03', short: 0 });
    });

    it('lets go of the money then, for the goals after it', () => {
      const goals = [last(), goal('trip', on('2027-12-01'))];
      // 600 of the 1000 by March; the trip starts in April
      expect(months(goals, saving(200))).toEqual({
        car: null,
        trip: '2027-08',
      });
    });

    it('takes one that is overdue as due today', () => {
      const [f] = forecast([last(on('2026-12-01'))], saving(200), today);
      expect(f.short).toBe(1000);
    });

    it('saves for a bill again once it is paid', () => {
      const bill = goal('insurance', {
        ...on('2027-02-01'),
        targetAmount: 400,
        pays: { every: 6 },
      });
      const trip = goal('trip', on('2027-12-01'));
      // February: insurance full. Its next one, in August, comes before the trip
      expect(months([bill, trip], saving(200))).toEqual({
        insurance: '2027-02',
        trip: '2027-09',
      });
      const paid = { ...bill, settled: true, ...on('2026-12-10') };
      expect(months([paid, trip], saving(200))).toEqual({ trip: '2027-07' });
    });
  });
});

describe('enough', () => {
  it('is nothing to say when every goal is in time', () => {
    expect(enough([goal('a')], saving(200), today)).toBeNull();
  });

  it('is the least with which every goal is in time', () => {
    const goals = [
      goal('sooner', on('2027-04-20')),
      goal('later', on('2027-12-20')),
    ];
    // 1000 by April over four months; 2000 by December over twelve
    const found = enough(goals, saving(100, { soFar: 0 }), today);
    // This month still counts, as nothing has come in it
    expect(found).toBe(200);
    expect(enough(goals, saving(100, { soFar: 5000 }), today)).toBe(250);
  });

  it('counts a payment by its day', () => {
    const car = goal('car', { ...on('2027-02-10'), pays: { every: null } });
    const savings = saving(100, { soFar: 1000, arrivedBy: () => 0 });
    expect(enough([car], savings, today)).toBe(1000);
  });

  it('leaves out what no monthly amount can help', () => {
    const goals = [
      goal('overdue', on('2026-10-01')),
      goal('now', on('2026-12-31')),
    ];
    expect(enough(goals, saving(100), today)).toBeNull();
  });
});
