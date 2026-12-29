import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Asset, AssetCosts, CarComparison, CarOffer, Loan } from '../api/client';
import { i18n } from '../i18n/i18n';
import {
  compare, emptyComparison, handBackText, loanText, momentOf, monthAfter, monthChoices, moreText, offerParts, ownCar, ownLoss,
  planRows, verdict, whenText, type OwnCar,
} from './car-comparison';

const TODAY = '2026-12-28';
const part = (kind: string, id: string | null, name: string | null, amount: number) => ({ kind, id, name, icon: null, amount, payments: [] });
const costs = (over = {}): AssetCosts => ({
  assets: [{
    id: 'car', name: 'Small car', kind: 'CAR', since: '2024-12-28', soldOn: null, chosen: true, changes: true, years: [], readings: [], asks: [],
    likely: { categoryIds: [], recurringIds: [], fuelIds: [] }, km: { perYear: 12000, each: 0.4, fuel: 0.1 },
    year: {
      from: '2025-12-01', to: '2026-11-30', months: 12, total: 0, perMonth: 0, lost: 0, gained: 0, paidPerMonth: 0,
      parts: [part('category', 'petrol', 'Petrol', 1200), part('bill', 'policy', 'Car insurance', 500), part('category', 'garage', 'Garage', 300), part('loan', 'l', 'Car loan', 400), part('none', null, null, 40)],
    },
    ...over,
  }],
  categories: [{ id: 'petrol', isFuel: true }, { id: 'garage', isFuel: false }], bills: [], loans: [],
} as unknown as AssetCosts);
const asset = (over = {}) => ({ id: 'car', name: 'Small car', kind: 'CAR', worth: 10000, yearlyChange: -15, values: [], ...over }) as Asset;
/** 18 more payments, the last one of 6,000 on 5 June 2028. */
const loan = (over = {}) => ({
  id: 'l', assetId: 'car', owed: 9000, rate: 6, paymentsLeft: 18, finalPayment: 6000, endsOn: '2028-06-05',
  next: { due: '2027-01-05', amount: 218.5, interest: 45, principal: 173.5 }, ...over,
}) as Loan;
const own = (over = {}, loans: Loan[] = [loan()], of = {}): OwnCar => ownCar(costs(over), asset(of), loans, TODAY)!;
const offer = (over: Partial<CarOffer> = {}): CarOffer => ({
  name: 'Blue one', price: 20000, age: 0, fees: 0, borrowed: 0, rate: 0, months: 0, final: null,
  energy: 'PETROL', uses: 5, unitPrice: null, loses: null, parts: [], ...over,
});
const choice = (over: Partial<CarComparison> = {}): CarComparison => ({ ...emptyComparison(), cars: [offer()], ...over });

beforeEach(() => {
  i18n.setLocale('en');
  localStorage.setItem('priperfin_currency', 'EUR');
});
afterEach(() => localStorage.removeItem('priperfin_currency'));

describe('ownCar', () => {
  it('takes a year of what it cost, with the fuel apart and the loan from what is owed', () => {
    const car = own();
    expect(car.fuel).toBe(1200);
    expect(car.parts).toEqual([
      { key: 'bill|policy', name: 'Car insurance', icon: null, amount: 500 },
      { key: 'category|garage', name: 'Garage', icon: null, amount: 300 },
      { key: 'none|', name: 'Without a category', icon: null, amount: 40 },
    ]);
    expect(car).toMatchObject({ kmPerYear: 12000, worth: 10000, loses: 15, months: 12 });
    // This month's payment was made: the next one is in January
    expect(car.loans).toEqual([{ owed: 9000, rate: 6, months: 18, payment: 218.5, final: 6000, lag: 1 }]);
    expect(car.last).toEqual({ day: '2028-06-05', month: 18, amount: 6000 });
  });

  it('makes a year of fewer months', () => {
    const year = { ...costs().assets[0].year, months: 6, parts: [part('category', 'petrol', 'Petrol', 600)] };
    expect(own({ year })).toMatchObject({ fuel: 1200, months: 6 });
  });

  it('is nothing while it is not known what it costs, or once it was sold', () => {
    for (const over of [{ year: null }, { soldOn: '2026-10-01' }, { chosen: false, year: { ...costs().assets[0].year, parts: [] } }]) {
      expect(ownCar(costs(over), asset(), [], TODAY)).toBeNull();
    }
  });

  it('leaves out loans of something else, and those paid off', () => {
    expect(own({}, [loan({ assetId: null }), loan({ owed: 0, next: null })])).toMatchObject({ loans: [], last: null });
    expect(own({}, [loan({ finalPayment: null })])).toMatchObject({ last: null });
  });

  it('goes by the table when nobody said what it loses', () => {
    const car = own({}, [], { yearlyChange: null });
    expect(car.loses).toBeNull();
    // Two years old: 67 to 28 per cent in five years
    expect(ownLoss(car, null, 60)).toBeCloseTo((1 - (28 / 67) ** 0.2) * 100, 0);
    expect(ownLoss(car, 9, 60)).toBe(9);
    expect(ownLoss(own(), null, 60)).toBe(15);
  });
});

describe('when it is replaced', () => {
  it('counts the months, and knows the day of the last payment', () => {
    expect(momentOf('now', own(), TODAY)).toEqual({ when: 'now', month: 0, day: TODAY, isLast: false });
    expect(momentOf('last', own(), TODAY)).toEqual({ when: 'last', month: 18, day: '2028-06-05', isLast: true });
    expect(momentOf('2027-10', own(), TODAY)).toEqual({ when: '2027-10', month: 10, day: '2027-10-01', isLast: false });
    expect(momentOf('2028-06', own(), TODAY)).toMatchObject({ when: 'last', isLast: true });
  });

  it('is now when the month has passed or there is no last payment any more', () => {
    expect(momentOf('2026-03', own(), TODAY)).toMatchObject({ when: 'now', month: 0 });
    expect(momentOf('last', own({}, []), TODAY)).toMatchObject({ when: 'now', month: 0, isLast: false });
  });

  it('offers the months ahead by year', () => {
    const years = monthChoices(TODAY);
    expect(years[0]).toMatchObject({ year: '2027' });
    expect(years[0].months).toHaveLength(12);
    expect(years.flatMap((y) => y.months)).toHaveLength(120);
    expect(monthAfter('2026-12-28', 1)).toBe('2027-01');
    expect(monthAfter('2026-12-28', 24)).toBe('2028-12');
  });

  it('is told in words', () => {
    expect(whenText(momentOf('now', own(), TODAY))).toBe('Now');
    expect(whenText(momentOf('last', own(), TODAY))).toBe('At the last payment, June 2028');
    expect(whenText(momentOf('2027-10', own(), TODAY))).toBe('October 2027');
  });
});

describe('offerParts', () => {
  it('starts with what their own costs, and keeps what was typed in', () => {
    const parts = offerParts({ parts: [{ key: 'bill|policy', name: 'Car insurance', amount: 420 }, { key: 'bill|gone', name: 'Parking', amount: 60 }, { key: 'other|', name: '', amount: 10 }] }, own());
    expect(parts.map((p) => [p.name, p.amount, p.typed])).toEqual([
      ['Car insurance', 420, true], ['Garage', 300, false], ['Without a category', 40, false], ['Parking', 60, true], ['Anything else', 10, true],
    ]);
  });
});

describe('compare', () => {
  it('drives the other one for the same years, whenever it is bought', () => {
    expect(compare(own(), choice({ years: 3 }), TODAY).months).toBe(36);
    expect(compare(own(), choice({ years: 3, when: 'last' }), TODAY).months).toBe(54);
  });

  it('works out the fuel from the kilometres, for both', () => {
    const at = (over: Partial<CarComparison>) => {
      const { keep, cars: [car] } = compare(own(), choice({ years: 3, ...over }), TODAY);
      return [keep.fuel / 3, car.plan.fuel / 3].map((n) => Math.round(n * 100) / 100);
    };
    // 12,000 km, 5 litres each 100, at 1.45
    expect(at({})).toEqual([1200, 870]);
    expect(at({ kmPerYear: 6000 })).toEqual([600, 435]);
    expect(at({ cars: [offer({ unitPrice: 1.7 })] })).toEqual([1200, 1020]);
    expect(at({ cars: [offer({ energy: 'POWER', uses: 16 })] })[1]).toBeCloseTo(422.4);
  });

  it('adds repairs only to their own', () => {
    const { keep, cars: [car] } = compare(own(), choice({ years: 3, repairs: 100 }), TODAY);
    expect(keep.other).toBe(3 * 940);
    expect(car.plan.other).toBe(3 * 840);
  });

  it('shows now and the last payment next to the month chosen', () => {
    const { cars: [car], moment } = compare(own(), choice({ when: '2027-10' }), TODAY);
    expect(car.moments.map((m) => m.moment.when)).toEqual(['now', '2027-10', 'last']);
    expect(car.moments[1]).toMatchObject({ moment, perMonth: car.plan.perMonth, more: car.more });
    // Without either there is nothing else to say
    expect(compare(own({}, []), choice(), TODAY).cars[0].moments).toEqual([]);
  });

  it('uses what they get for theirs, and handing it back, only in the month they said it for', () => {
    const { cars: [car] } = compare(own(), choice({ when: 'last', handBack: true, sellFor: 1 }), TODAY);
    const { cars: [plain] } = compare(own(), choice({ when: 'now' }), TODAY);
    expect(car.plan.day).toMatchObject({ get: 0, needed: 20000 });
    expect(car.moments[0].perMonth).toBe(plain.plan.perMonth);
    expect(compare(own(), choice({ when: 'now', handBack: true }), TODAY).cars[0].plan.day!.get).toBe(10000);
  });

  it('never borrows more than the price', () => {
    const { cars: [car] } = compare(own(), choice({ cars: [offer({ borrowed: 30000, rate: 5, months: 48 })] }), TODAY);
    expect(car.plan.day!.borrowed).toBe(20000);
  });
});

describe('in words', () => {
  const said = (over: Partial<CarComparison>, car = own()) => verdict(compare(car, choice(over), TODAY));
  const cheap = offer({ name: 'Red one', price: 8000, age: 13, uses: 4 });

  it('says which one costs least', () => {
    expect(said({ cars: [] })).toEqual([]);
    expect(said({})[0]).toMatch(/^Keeping yours costs least: €\d+ a month\. Blue one is next, with €\d+ a month more\.$/);
    expect(said({ cars: [offer(), cheap] })[0]).toMatch(/^Red one costs least: €\d+ a month, €\d+ less than keeping yours\.$/);
    expect(said({ cars: [cheap, { ...cheap, name: 'Twin' }] })[0]).toMatch(/keeping yours\. Twin costs about the same\.$/);
  });

  it('does not make much of a small difference', () => {
    const car = own({}, []);
    const same = offer({ name: 'Same', price: 10000, loses: 15, uses: 10 / 1.45 });
    expect(said({ cars: [same] }, car)).toEqual(['Keeping yours and Same cost about the same: €0 a month between them.']);
  });

  it('says when another time would be better', () => {
    // A worn out car at a high price: the later, the better
    const later = said({ cars: [offer({ price: 30000, uses: 1, parts: [{ key: 'bill|policy', name: '', amount: 0 }] })], when: 'now', repairs: 0 });
    expect(later).toHaveLength(1);
    expect(said({ cars: [cheap], when: 'last' })[1]).toMatch(/^Replacing it now would cost less: Red one, €\d+ a month, €\d+ less than keeping yours\.$/);
    expect(said({ cars: [cheap], when: 'now' })).toHaveLength(1);
  });

  it('says how much more or less, and from when', () => {
    expect(moreText({ more: 12.4 })).toBe('€12 a month more than keeping yours');
    expect(moreText({ more: -12.4 })).toBe('€12 a month less than keeping yours');
    expect(moreText({ more: -12.4, cheaperFrom: 3 })).toBe('€12 a month less than keeping yours · cheaper in total from year 3');
    expect(moreText({ more: 0.2 })).toBe('As much as keeping yours');
  });

  it('says until when a loan is paid', () => {
    const { keep, cars: [car], moment } = compare(own(), choice({ when: '2027-10', cars: [offer({ borrowed: 9000, rate: 6, months: 48 })] }), TODAY);
    expect(loanText(keep, own(), moment, TODAY)).toBe('With its loan, until June 2028. The last payment is €6,000.');
    expect(loanText(car.plan, own(), moment, TODAY)).toBe('With its loan, until October 2031.');
    const none = compare(own({}, []), choice(), TODAY);
    expect(loanText(none.keep, own({}, []), none.moment, TODAY)).toBeNull();
  });

  it('says whether handing it back pays', () => {
    expect(handBackText({ worth: 8000, owed: 5970 })).toContain('€2,030 more than you would still owe');
    expect(handBackText({ worth: 5000, owed: 5970 })).toContain('€970 less than you would still owe');
  });

  it('has the same rows for each car, which come to the monthly figure', () => {
    const { keep, cars: [car], months } = compare(own(), choice({ cars: [offer({ fees: 900 })] }), TODAY);
    for (const plan of [keep, car.plan]) {
      const rows = planRows(plan, months);
      expect(rows.map((r) => r.key)).toEqual(['fuel', 'other', 'interest', 'lost', 'atOnce']);
      expect(rows.reduce((sum, r) => sum + r.amount, 0)).toBeCloseTo(plan.perMonth, 1);
    }
  });
});
