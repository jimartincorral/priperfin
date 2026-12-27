import {
  addMonths,
  averageFigures,
  BudgetChange,
  BudgetState,
  carryInto,
  changeBudget,
  monthFigures,
  monthSpan,
  nextChange,
  restartRollover,
  spendNeededFrom,
  stateAt,
  TimelineEntry,
  yearFigures,
} from './budget-engine';

const forever = (state: Partial<BudgetState> = {}): TimelineEntry[] => [
  { amount: 100, period: 'MONTHLY', rolloverFrom: null, until: null, ...state },
];

const change = (overrides: Partial<BudgetChange>): BudgetChange => ({
  amount: 100,
  period: 'MONTHLY',
  rollover: false,
  month: '2026-06',
  ...overrides,
});

/** Spend per month from a plain object; anything not listed is 0. */
const spend = (months: Record<string, number>) => (month: string) =>
  months[month] ?? 0;

const amounts = (timeline: TimelineEntry[], months: string[]) =>
  months.map((m) => stateAt(timeline, m).amount);

describe('budget-engine', () => {
  describe('months', () => {
    it('steps across years in both directions', () => {
      expect(addMonths('2026-12', 1)).toBe('2027-01');
      expect(addMonths('2026-01', -1)).toBe('2025-12');
      expect(addMonths('2026-03', 24)).toBe('2028-03');
      expect(monthSpan('2026-11', 3)).toEqual([
        '2026-11',
        '2026-12',
        '2027-01',
      ]);
    });
  });

  describe('changing a budget', () => {
    it('leaves earlier months as they were', () => {
      const timeline = changeBudget(forever(), change({ amount: 150 }));
      const months = ['2020-01', '2026-05', '2026-06', '2030-01'];
      expect(amounts(timeline, months)).toEqual([100, 100, 150, 150]);
    });

    it('keeps one state per change, however often a month is edited', () => {
      let timeline = changeBudget(forever(), change({ amount: 150 }));
      timeline = changeBudget(timeline, change({ amount: 160 }));
      expect(timeline).toHaveLength(2);
      expect(amounts(timeline, ['2026-05', '2026-06'])).toEqual([100, 160]);
      // Back to what it was: as if nothing had happened
      timeline = changeBudget(timeline, change({ amount: 100 }));
      expect(timeline).toEqual(forever());
    });

    it('can start next month, and says so until then', () => {
      const timeline = changeBudget(
        forever(),
        change({ amount: 200, month: '2026-07' }),
      );
      expect(stateAt(timeline, '2026-06').amount).toBe(100);
      expect(nextChange(timeline, '2026-06')).toMatchObject({
        from: '2026-07',
        amount: 200,
      });
      expect(nextChange(timeline, '2026-07')).toBeNull();
    });

    it('replaces a planned change when this month is edited', () => {
      const planned = changeBudget(
        forever(),
        change({ amount: 200, month: '2026-07' }),
      );
      const timeline = changeBudget(planned, change({ amount: 120 }));
      expect(amounts(timeline, ['2026-05', '2026-06', '2026-07'])).toEqual([
        100, 120, 120,
      ]);
      // Saving the current figure again cancels the plan
      expect(changeBudget(planned, change({ amount: 100 }))).toEqual(forever());
    });

    it('can cover every month, past ones included', () => {
      let timeline = changeBudget(forever(), change({ amount: 150 }));
      timeline = changeBudget(
        timeline,
        change({ amount: 90, month: '2026-08', allMonths: true }),
      );
      expect(timeline).toEqual(forever({ amount: 90 }));
    });

    it('treats 0 and null alike as no budget', () => {
      const none = changeBudget(forever(), change({ amount: 0 }));
      expect(stateAt(none, '2026-06').amount).toBeNull();
      expect(monthFigures(none, '2026-06', spend({}))).toBeNull();
      expect(monthFigures(none, '2026-05', spend({}))).not.toBeNull();
    });
  });

  describe('rollover', () => {
    const from = (month: string, amount = 100) =>
      forever({ amount, rolloverFrom: month });

    it('carries unspent and overspent money', () => {
      const timeline = from('2026-01');
      const spent = spend({ '2026-01': 80, '2026-02': 150, '2026-03': 10 });
      expect(carryInto(timeline, '2026-01', spent)).toBe(0);
      expect(carryInto(timeline, '2026-02', spent)).toBe(20);
      expect(carryInto(timeline, '2026-03', spent)).toBe(-30);
      expect(monthFigures(timeline, '2026-03', spent)).toMatchObject({
        budget: 100,
        carry: -30,
        available: 70,
        spent: 10,
        remaining: 60,
        over: false,
      });
    });

    it('is over budget once the running balance is gone', () => {
      const spent = spend({ '2026-01': 250 });
      expect(monthFigures(from('2026-01'), '2026-02', spent)).toMatchObject({
        available: -50,
        spent: 0,
        over: true,
      });
    });

    it('carries across years', () => {
      expect(carryInto(from('2025-11', 10), '2026-02', spend({}))).toBe(30);
    });

    it('starts in the month it is switched on', () => {
      const timeline = changeBudget(forever(), change({ rollover: true }));
      expect(stateAt(timeline, '2026-05').rolloverFrom).toBeNull();
      expect(carryInto(timeline, '2026-06', spend({}))).toBe(0);
      expect(carryInto(timeline, '2026-07', spend({}))).toBe(100);
    });

    it('does not start earlier because the amount covers all months', () => {
      const timeline = changeBudget(
        forever(),
        change({ amount: 50, rollover: true, allMonths: true }),
      );
      expect(amounts(timeline, ['2026-01', '2026-06'])).toEqual([50, 50]);
      expect(carryInto(timeline, '2026-07', spend({}))).toBe(50);
    });

    it('keeps its balance when the amount changes', () => {
      const timeline = changeBudget(
        from('2026-04'),
        change({ amount: 200, rollover: true }),
      );
      // April and May at 100, June at 200
      expect(carryInto(timeline, '2026-06', spend({}))).toBe(200);
      expect(carryInto(timeline, '2026-07', spend({}))).toBe(400);
    });

    it('starts again from zero without touching the months before', () => {
      const timeline = restartRollover(from('2026-01'), '2026-06');
      expect(carryInto(timeline, '2026-05', spend({}))).toBe(400);
      expect(carryInto(timeline, '2026-06', spend({}))).toBe(0);
      expect(carryInto(timeline, '2026-07', spend({}))).toBe(100);
    });

    it('keeps past balances when it is switched off', () => {
      const timeline = changeBudget(from('2026-01'), change({}));
      expect(carryInto(timeline, '2026-05', spend({}))).toBe(400);
      expect(carryInto(timeline, '2026-06', spend({}))).toBe(0);
      expect(carryInto(timeline, '2026-07', spend({}))).toBe(0);
    });

    it('counts a refund in full even when it exceeds the spending', () => {
      const spent = spend({ '2026-01': -40 });
      expect(monthFigures(from('2026-01'), '2026-01', spent)?.spent).toBe(0);
      expect(carryInto(from('2026-01'), '2026-02', spent)).toBe(140);
    });

    it('is dropped for yearly budgets', () => {
      const timeline = changeBudget(
        forever(),
        change({ period: 'YEARLY', rollover: true }),
      );
      expect(stateAt(timeline, '2026-06').rolloverFrom).toBeNull();
    });

    it('needs spending from where the balance starts', () => {
      expect(spendNeededFrom(from('2025-03'), '2026-06')).toBe('2025-03');
      expect(spendNeededFrom(from('2026-09'), '2026-06')).toBe('2026-06');
      expect(spendNeededFrom(forever({ period: 'YEARLY' }), '2026-06')).toBe(
        '2026-01',
      );
    });
  });

  describe('yearly budgets', () => {
    const yearly = forever({ amount: 600, period: 'YEARLY' });
    const spent = spend({ '2025-12': 99, '2026-03': 320, '2026-08': 400 });

    it('measures a month on the year so far', () => {
      expect(monthFigures(yearly, '2026-06', spent)).toMatchObject({
        period: 'YEARLY',
        available: 600,
        spent: 320,
        remaining: 280,
        over: false,
      });
      expect(monthFigures(yearly, '2026-08', spent)?.over).toBe(true);
      expect(monthFigures(yearly, '2027-01', spent)?.spent).toBe(0);
    });

    it('is the whole budget in a year view', () => {
      expect(yearFigures(yearly, 2026, spent)).toMatchObject({
        budget: 600,
        spent: 720,
        remaining: -120,
      });
    });
  });

  describe('year view', () => {
    it('adds up what each month had', () => {
      const timeline = changeBudget(forever(), change({ amount: 200 }));
      expect(yearFigures(timeline, 2026, spend({}))).toMatchObject({
        budget: 5 * 100 + 7 * 200,
        budgetedMonths: 12,
      });
    });

    it('does not hold months without a budget against it', () => {
      const timeline = changeBudget(
        forever({ amount: null }),
        change({ amount: 100, month: '2026-11' }),
      );
      const spent = spend({ '2026-02': 900, '2026-11': 80, '2026-12': 90 });
      expect(yearFigures(timeline, 2026, spent)).toMatchObject({
        budget: 200,
        spent: 170,
        budgetedMonths: 2,
        over: false,
      });
      expect(yearFigures(timeline, 2025, spent)).toBeNull();
    });

    it('starts with what was carried into January', () => {
      const timeline = forever({ rolloverFrom: '2025-11' });
      expect(yearFigures(timeline, 2026, spend({}))).toMatchObject({
        budget: 1200,
        carry: 200,
        available: 1400,
      });
      const restarted = restartRollover(timeline, '2026-05');
      expect(yearFigures(restarted, 2026, spend({}))?.carry).toBe(0);
    });

    it('ends the year where December does', () => {
      const timeline = forever({ rolloverFrom: '2025-11' });
      const spent = spend({ '2025-12': 50, '2026-04': 700, '2026-12': 20 });
      expect(yearFigures(timeline, 2026, spent)?.remaining).toBe(
        monthFigures(timeline, '2026-12', spent)?.remaining,
      );
    });
  });

  it('averages budget and spending over the same months', () => {
    const timeline = changeBudget(forever(), change({ amount: 200 }));
    const span = ['2026-05', '2026-06'];
    const spent = spend({ '2026-05': 90, '2026-06': 250 });
    expect(averageFigures(timeline, span, spent)).toMatchObject({
      budget: 150,
      spent: 170,
      over: true,
    });
    const yearly = forever({ amount: 600, period: 'YEARLY' });
    expect(averageFigures(yearly, span, spent)?.budget).toBe(50);
  });
});
