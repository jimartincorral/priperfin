import type { Asset, AssetCost, AssetCosts, CarComparison, CarEnergy, CarOffer, Loan } from '../api/client';
import { i18n } from '../i18n/i18n';
import { byAge, byPercent, cheaperFrom, runPlan, yearlyLoss, type Car, type CarLoan, type Plan, type Swap, type SwapDay } from './car-choice';
import { monthName, whole } from './savings-pace';

/** From what is known about their car and what was typed in, to the figures and how they read. */

const t = (key: string, params?: Record<string, string | number>) => i18n.t(`car_choice.${key}`, params);
const round = (value: number) => whole(Math.round(value));

export const MOST_CARS = 3;
/** Years with the other car. */
export const SPANS = [3, 5, 7, 10];
/** How far ahead it can be replaced, in months. */
const LAST_MONTH = 120;
/** Of what keeping it costs: with less between them, two cost about the same. */
const SAME = 0.03;

/**
 * About what a litre or a kWh cost in Spain in December 2026, the kWh at home
 * with taxes. Only a start: the screen says so and lets it be changed.
 */
export const UNIT_PRICES: Record<CarEnergy, number> = { PETROL: 1.45, DIESEL: 1.6, POWER: 0.22 };

export const emptyComparison = (): CarComparison => ({
  when: 'now', years: 5, kmPerYear: null, sellFor: null, handBack: false, earlyFee: 0, repairs: 0, loses: null, cars: [],
});

// ---- Months ----

const index = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
export const monthAfter = (month: string, count: number): string => {
  const n = index(month) + count;
  return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`;
};
const monthsTo = (from: string, to: string) => index(to) - index(from);

// ---- Their own car ----

export interface OwnPart { key: string; name: string; icon: string | null; amount: number }

export interface OwnCar {
  id: string;
  name: string;
  /** How many months the costs are from: twelve, or fewer. */
  months: number;
  /** A year, as it is now. */
  fuel: number;
  parts: OwnPart[];
  kmPerYear: number | null;
  worth: number;
  /** Per cent a year it was said to lose; null: by the table. */
  loses: number | null;
  /** Years since it became theirs. */
  age: number;
  loans: CarLoan[];
  /** The larger last payment of its loan. */
  last: { day: string; month: number; amount: number } | null;
}

/** Null: it is not known yet what it costs. */
export function ownCar(costs: AssetCosts, asset: Asset, loans: Loan[], today: string): OwnCar | null {
  const cost = costs.assets.find((a) => a.id === asset.id);
  if (!cost?.year || cost.soldOn || (!cost.chosen && !cost.year.parts.length)) return null;
  const { months, parts } = cost.year;
  const fuelIds = new Set(costs.categories.filter((c) => c.isFuel).map((c) => c.id));
  const isFuel = (p: { kind: string; id: string | null }) => p.kind === 'category' && !!p.id && fuelIds.has(p.id);
  // Its loan is counted from what is still owed, not from what was paid
  const spent = parts.filter((p) => p.kind !== 'loan').map((p) => ({ ...p, amount: (p.amount / months) * 12 }));
  const open = loans.filter((l) => l.assetId === asset.id && l.owed > 0 && l.next);
  const withLast = open.filter((l) => l.finalPayment && l.endsOn).sort((a, b) => b.endsOn!.localeCompare(a.endsOn!))[0];
  return {
    id: asset.id,
    name: asset.name,
    months: Math.max(1, Math.round(months)),
    fuel: spent.filter(isFuel).reduce((sum, p) => sum + p.amount, 0),
    parts: spent.filter((p) => !isFuel(p)).map((p) => ({
      key: `${p.kind}|${p.id ?? ''}`, name: p.name ?? i18n.t('ownership.part_none'), icon: p.icon, amount: Math.round(p.amount * 100) / 100,
    })),
    kmPerYear: cost.km?.perYear ?? null,
    worth: asset.worth,
    loses: asset.yearlyChange === null ? null : -asset.yearlyChange,
    age: yearsSince(cost, today),
    loans: open.map((l) => ({
      owed: l.owed,
      rate: l.rate,
      months: l.paymentsLeft,
      payment: l.next!.amount,
      final: l.finalPayment,
      lag: Math.max(0, monthsTo(today, l.next!.due)),
    })),
    last: withLast
      ? { day: withLast.endsOn!, month: Math.max(0, monthsTo(today, withLast.endsOn!)), amount: withLast.finalPayment! }
      : null,
  };
}

const yearsSince = ({ since }: AssetCost, today: string) =>
  since ? Math.max(0, (Date.parse(today) - Date.parse(since)) / (365.25 * 86_400_000)) : 0;

/** Per cent a year it loses over those months, wherever that comes from. */
export const ownLoss = (own: OwnCar, typed: number | null, months: number) =>
  typed ?? own.loses ?? yearlyLoss(own.age, months);

// ---- What was typed in ----

export interface Moment {
  /** As it is saved. */
  when: string;
  /** Months from now. */
  month: number;
  day: string;
  /** The day of the larger last payment. */
  isLast: boolean;
}

/** When it is replaced. What has passed, or is no longer there, is now. */
export function momentOf(when: string, own: OwnCar, today: string): Moment {
  const last = own.last && own.last.month <= LAST_MONTH ? own.last : null;
  const month = when === 'last' ? last?.month ?? 0
    : when === 'now' ? 0
    : Math.min(LAST_MONTH, Math.max(0, monthsTo(today, when)));
  const isLast = !!last && month === last.month && when !== 'now';
  return {
    when: isLast ? 'last' : month ? when : 'now',
    month,
    day: isLast ? last.day : month ? `${monthAfter(today, month)}-01` : today,
    isLast,
  };
}

/** The months it can be replaced in, by year. */
export function monthChoices(today: string): { year: string; months: string[] }[] {
  const years = new Map<string, string[]>();
  for (let i = 1; i <= LAST_MONTH; i++) {
    const month = monthAfter(today, i);
    years.set(month.slice(0, 4), [...(years.get(month.slice(0, 4)) ?? []), month]);
  }
  return [...years].map(([year, months]) => ({ year, months }));
}

export interface OfferPart extends OwnPart {
  /** Not as for their own. */
  typed: boolean;
}

/** What insurance, garage and the rest come to with that car, a year. */
export function offerParts(offer: Pick<CarOffer, 'parts'>, own: OwnCar): OfferPart[] {
  const typed = new Map(offer.parts.map((p) => [p.key, p]));
  return [
    ...own.parts.map((p) => ({ ...p, amount: typed.get(p.key)?.amount ?? p.amount, typed: typed.has(p.key) })),
    // What their own no longer has was typed in for this one all the same
    ...offer.parts.filter((p) => !own.parts.some((o) => o.key === p.key))
      .map((p) => ({ ...p, name: p.name || t('part_else'), icon: null, typed: true })),
  ];
}

export const kmOf = (own: OwnCar, choice: CarComparison) => choice.kmPerYear ?? own.kmPerYear;

export const fuelOf = ({ energy, uses, unitPrice }: Pick<CarOffer, 'energy' | 'uses' | 'unitPrice'>, km: number) =>
  (km / 100) * uses * (unitPrice ?? UNIT_PRICES[energy]);

const sum = (parts: { amount: number }[]) => parts.reduce((total, p) => total + p.amount, 0);

function asCar(own: OwnCar, choice: CarComparison): Car {
  const { worth, age } = own;
  const loses = choice.loses ?? own.loses;
  return {
    fuel: own.kmPerYear && choice.kmPerYear ? (own.fuel * choice.kmPerYear) / own.kmPerYear : own.fuel,
    other: sum(own.parts) + choice.repairs,
    worth: loses === null ? byAge(worth, age) : byPercent(worth, loses),
    loans: own.loans,
  };
}

function swapFor(offer: CarOffer, own: OwnCar, choice: CarComparison, moment: Moment, chosen: boolean): Swap {
  const { price, borrowed, rate, months, final } = offer;
  return {
    month: moment.month,
    price,
    fees: offer.fees,
    car: {
      fuel: fuelOf(offer, kmOf(own, choice) ?? 0),
      other: sum(offerParts(offer, own)),
      worth: offer.loses === null ? byAge(price, offer.age) : byPercent(price, offer.loses),
      loans: borrowed > 0 ? [{ owed: Math.min(borrowed, price), rate, months, final }] : [],
    },
    // Said for the month that was chosen
    sellFor: chosen ? choice.sellFor : null,
    handBack: chosen && moment.isLast && choice.handBack,
    earlyFee: choice.earlyFee,
  };
}

// ---- The comparison ----

export interface Compared {
  offer: CarOffer;
  plan: Plan;
  /** Than keeping theirs. */
  more: number;
  cheaperFrom: number | null;
  /** What it comes to when it is replaced at other times, and the chosen one. */
  moments: AtMoment[];
}

export interface AtMoment {
  moment: Moment;
  perMonth: number;
  /** Than keeping theirs, until the same day. */
  more: number;
}

export interface Comparison {
  moment: Moment;
  /** From today until the other one was driven for the years chosen. */
  months: number;
  keep: Plan;
  cars: Compared[];
}

/**
 * Whenever it is replaced, the other one is driven for the same years after
 * that. Over a fixed time, replacing it later would look dearer than it is: a
 * car loses most in its first years, and those would be all that counts.
 */
export function compare(own: OwnCar, choice: CarComparison, today: string): Comparison {
  const moment = momentOf(choice.when, own, today);
  const car = asCar(own, choice);
  const until = (m: Moment) => m.month + choice.years * 12;
  const keep = runPlan(car, until(moment));
  // Now and the day of the last payment are when people decide
  const moments = [moment, ...['now', 'last'].map((when) => momentOf(when, own, today))]
    .filter((m, i, all) => all.findIndex((x) => x.month === m.month) === i)
    .sort((a, b) => a.month - b.month)
    .map((m) => ({ moment: m, kept: m === moment ? keep : runPlan(car, until(m)) }));
  return {
    moment,
    months: until(moment),
    keep,
    cars: choice.cars.map((offer) => {
      const plan = runPlan(car, until(moment), swapFor(offer, own, choice, moment, true));
      return {
        offer,
        plan,
        more: plan.perMonth - keep.perMonth,
        cheaperFrom: cheaperFrom(keep, plan),
        moments: moments.length < 2 ? [] : moments.map(({ moment: m, kept }) => {
          const { perMonth } = m === moment ? plan : runPlan(car, until(m), swapFor(offer, own, choice, m, false));
          return { moment: m, perMonth, more: perMonth - kept.perMonth };
        }),
      };
    }),
  };
}

// ---- In words ----

export const whenText = ({ when, day }: Pick<Moment, 'when' | 'day'>): string =>
  when === 'now' ? t('when_now') : when === 'last' ? t('when_last', { month: monthName(day.slice(0, 7)) }) : monthName(day.slice(0, 7));

/** Which one costs least, and by how much; and whether another time would be better. */
export function verdict({ keep, cars, moment }: Comparison): string[] {
  if (!cars.length) return [];
  const said = [atMoment(keep, cars)];
  const others = cars.flatMap(({ offer, moments }) =>
    moments.filter((m) => m.moment !== moment).map((m) => ({ ...m, name: offer.name })));
  const best = others.sort((a, b) => a.more - b.more)[0];
  if (best && best.more < Math.min(0, ...cars.map((c) => c.more)) - keep.perMonth * SAME) {
    said.push(t(best.moment.when === 'now' ? 'verdict_now' : 'verdict_last', {
      name: best.name, month: monthName(best.moment.day.slice(0, 7)), amount: round(best.perMonth), less: round(-best.more),
    }));
  }
  return said;
}

/** Handed back, it is no longer theirs to sell: whether that pays. */
export function handBackText({ worth, owed }: Pick<SwapDay, 'worth' | 'owed'>): string {
  const difference = Math.round(worth - owed);
  return t(difference > 0 ? 'hand_back_loses' : 'hand_back_saves', { worth: round(worth), amount: whole(Math.abs(difference)) });
}

function atMoment(keep: Plan, cars: Compared[]): string {
  const [best, second] = [...cars].sort((a, b) => a.more - b.more);
  const same = (difference: number) => Math.abs(difference) < keep.perMonth * SAME;
  const { name } = best.offer;
  if (same(best.more)) return t('verdict_same', { name, amount: round(Math.abs(best.more)) });
  if (best.more > 0) return t('verdict_keep', { amount: round(keep.perMonth), name, more: round(best.more) });
  const text = t('verdict_other', { name, amount: round(best.plan.perMonth), less: round(-best.more) });
  return second && same(second.more - best.more) ? `${text} ${t('verdict_close', { name: second.offer.name })}` : text;
}

export function moreText({ more, cheaperFrom: from }: { more: number; cheaperFrom?: number | null }): string {
  const amount = Math.round(more);
  if (!amount) return t('as_much');
  if (amount > 0) return t('more', { amount: whole(amount) });
  const less = t('less', { amount: whole(-amount) });
  return from && from > 1 ? `${less} · ${t('from_year', { year: from })}` : less;
}

/** What the monthly figure consists of; the same rows for every car. */
export function planRows(plan: Plan, months: number): { key: string; label: string; amount: number }[] {
  return (['fuel', 'other', 'interest', 'lost', 'atOnce'] as const).map((key) => ({
    key, label: t(`row_${key}`), amount: plan[key] / months,
  }));
}

/** Until when its loan is paid, and what comes last. Null: it has none. */
export function loanText({ day, loanMonths, final }: Plan, own: OwnCar, moment: Moment, today: string): string | null {
  if (!loanMonths) return null;
  // The first payment of a new one is a month after it is bought
  const last = day ? moment.month + loanMonths : Math.max(...own.loans.map((l) => (l.lag ?? 0) + l.months - 1));
  const month = monthName(monthAfter(today, last));
  return final ? t('loan_final', { month, amount: round(final) }) : t('loan_until', { month });
}
