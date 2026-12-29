import { describe, expect, it } from 'vitest';
import { byAge, byPercent, cheaperFrom, runPlan, yearlyLoss, type Car, type Swap } from './car-choice';
import { monthlyPayment } from './mortgage';

const worth = (from: number, loses = 0) => byPercent(from, loses);
const car = (over: Partial<Car> = {}): Car => ({ fuel: 1200, other: 600, worth: worth(10000), loans: [], ...over });
const swap = (over: Partial<Swap> = {}): Swap => ({
  month: 0, car: car({ worth: worth(20000) }), price: 20000, fees: 0, sellFor: null, handBack: false, earlyFee: 0, ...over,
});
/** Their loan: a larger last payment of 6,000 in 18 months. */
const balloon = { owed: 9000, rate: 6, months: 18, final: 6000, payment: monthlyPayment(9000, 6, 18, 6000) };

describe('what a car is worth later on', () => {
  it('follows the table from the age it has', () => {
    const fresh = byAge(20000, 0);
    expect([0, 12, 60, 144, 240].map(fresh)).toEqual([20000, 16800, 7800, 2000, 2000]);
    const used = byAge(8000, 4);
    expect(used(0)).toBe(8000);
    expect(used(12)).toBeCloseTo((8000 * 39) / 47);
    // Between two years, in between
    expect(fresh(6)).toBeCloseTo(18400);
  });

  it('loses the same part every year when that is typed in', () => {
    expect(byPercent(10000, 20)(12)).toBeCloseTo(8000);
    expect(byPercent(10000, 20)(24)).toBeCloseTo(6400);
  });

  it('says what the table comes to a year', () => {
    expect(yearlyLoss(0, 12)).toBeCloseTo(16);
    expect(byPercent(20000, yearlyLoss(0, 60))(60)).toBeCloseTo(byAge(20000, 0)(60));
    expect(yearlyLoss(15, 60)).toBe(0);
  });
});

describe('keeping it', () => {
  it('costs what is spent, the interest and the lost value', () => {
    const plan = runPlan(car({ worth: worth(10000, 10), loans: [{ owed: 1200, rate: 0, months: 12 }] }), 24);
    expect(plan).toMatchObject({ fuel: 2400, other: 1200, interest: 0, lost: 1900, atOnce: 0, cost: 5500, paid: 4800, day: null });
    expect(plan.perMonth).toBe(229.17);
    // The loan is paid off after a year
    expect(plan.years.map((y) => y.paid)).toEqual([3000, 1800]);
    expect(plan).toMatchObject({ monthly: 250, loanMonths: 12, final: null, worth: 8100, owed: 0 });
  });

  it('pays the larger last payment, which is no cost', () => {
    const plan = runPlan(car({ loans: [balloon] }), 36);
    expect(plan.owed).toBe(0);
    expect(plan.final).toBe(6000);
    expect(plan.cost).toBeCloseTo(3 * 1800 + plan.interest);
    expect(plan.paid).toBeCloseTo(3 * 1800 + 9000 + plan.interest);
    expect(plan.years[1].paid).toBeGreaterThan(plan.years[0].paid);
  });

  it('knows that the payment of this month was made', () => {
    const loan = { owed: 1200, rate: 0, months: 12 };
    expect(runPlan(car({ loans: [loan] }), 6).owed).toBe(600);
    expect(runPlan(car({ loans: [{ ...loan, lag: 1 }] }), 6).owed).toBe(700);
    expect(runPlan(car({ loans: [{ ...loan, lag: 1 }] }), 6).monthly).toBe(250);
  });

  it('does not count what it gains', () => {
    expect(runPlan(car({ worth: worth(10000, -10) }), 12)).toMatchObject({ lost: 0, cost: 1800, worth: 11000 });
  });
});

describe('replacing it', () => {
  it('counts the taxes and what it sells below its worth', () => {
    const plan = runPlan(car(), 12, swap({ fees: 900, sellFor: 9000 }));
    expect(plan.day).toMatchObject({ worth: 10000, get: 9000, needed: 20000 + 900 - 9000, lost: 1900 });
    expect(plan).toMatchObject({ atOnce: 1900, cost: 1800 + 1900, worth: 20000 });
  });

  it('keeps their own until then', () => {
    const other = car({ fuel: 300, other: 900, worth: worth(20000, 10) });
    const plan = runPlan(car({ worth: worth(10000, 20) }), 24, swap({ month: 12, car: other }));
    expect(plan.years[0]).toMatchObject({ fuel: 1200, other: 600, lost: 2000, atOnce: 0 });
    expect(plan.years[1]).toMatchObject({ fuel: 300, other: 900, lost: 2000 });
    // It brings what it is worth by then
    expect(plan.day).toMatchObject({ worth: 8000, get: 8000, needed: 12000, lost: 0 });
    expect(plan.monthly).toBe(100);
  });

  it('pays off what is owed on it, and the bank for doing so early', () => {
    const own = car({ loans: [balloon] });
    const plan = runPlan(own, 36, swap({ month: 6, earlyFee: 1 }));
    const owed = runPlan(own, 6).owed;
    expect(plan.day!.owed).toBe(owed);
    expect(plan.day!.fee).toBeCloseTo(owed / 100, 2);
    expect(plan.day!.needed).toBeCloseTo(20000 - 10000 + owed * 1.01, 1);
    // By the last payment it is no longer early
    expect(runPlan(own, 36, swap({ month: 17, earlyFee: 1 })).day!.fee).toBe(0);
  });

  it('hands it back instead of the last payment', () => {
    const own = car({ worth: worth(5000), loans: [balloon] });
    const back = runPlan(own, 36, swap({ month: 17, handBack: true }));
    const sold = runPlan(own, 36, swap({ month: 17 }));
    // Worth less than what is owed: handing it back saves the difference
    expect(back.day).toMatchObject({ get: 0, needed: 20000 });
    expect(back.day!.owed).toBeCloseTo(6000 / 1.005, 0);
    expect(back.day!.lost).toBeCloseTo(5000 - back.day!.owed, 1);
    expect(sold.cost - back.cost).toBeCloseTo(back.day!.owed - 5000, 1);
    expect(sold.day!.needed - back.day!.needed).toBeCloseTo(back.day!.owed - 5000, 1);
  });

  it('borrows part of the price', () => {
    const loan = { owed: 12000, rate: 6.9, months: 48 };
    const plan = runPlan(car(), 60, swap({ car: car({ worth: worth(20000), loans: [loan] }) }));
    expect(plan.day).toMatchObject({ borrowed: 12000, needed: 20000 - 12000 - 10000 });
    expect(plan.monthly).toBeCloseTo(150 + monthlyPayment(12000, 6.9, 48), 2);
    expect(plan).toMatchObject({ loanMonths: 48, owed: 0 });
    expect(plan.interest).toBeGreaterThan(1500);
  });

  it('costs what is paid and no longer there, whatever is paid when', () => {
    const own = car({ worth: worth(9000, 12), loans: [{ ...balloon, lag: 1 }] });
    const other = car({ fuel: 400, worth: byAge(24000, 1), loans: [{ owed: 15000, rate: 7.2, months: 60, final: 5000 }] });
    const before = 9000 - 9000;
    for (const extra of [
      null,
      swap({ month: 0, car: other, price: 24000, fees: 700, sellFor: 7500, earlyFee: 1 }),
      swap({ month: 9, car: other, price: 24000, fees: 700, sellFor: 6500, earlyFee: 1 }),
      swap({ month: 18, car: other, price: 24000, fees: 700, handBack: true }),
    ]) {
      const plan = runPlan(own, 60, extra);
      expect(plan.cost).toBeCloseTo(plan.paid - (plan.worth - plan.owed - before), 0);
      expect(plan.years.reduce((sum, y) => sum + y.cost, 0)).toBeCloseTo(plan.cost, 1);
    }
  });
});

describe('cheaperFrom', () => {
  it('is the year from which the other one has cost less for good', () => {
    const keep = runPlan(car({ fuel: 2400 }), 60);
    const cheap = car({ fuel: 400, worth: worth(20000) });
    // 5,000 at once, 2,000 a year less
    const other = runPlan(car({ fuel: 2400 }), 60, swap({ car: cheap, fees: 5000 }));
    expect(cheaperFrom(keep, other)).toBe(3);
    expect(cheaperFrom(other, keep)).toBeNull();
    expect(cheaperFrom(keep, keep)).toBeNull();
  });
});
