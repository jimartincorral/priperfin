import { beforeEach, describe, expect, it } from 'vitest';
import type { GoalForecast, SavingsPot } from '../api/client';
import { i18n } from '../i18n/i18n';
import { forecastText, monthName, paceBasis, paceTitle, paceVerdict, whole } from './savings-pace';

const forecast = (over: Partial<GoalForecast> = {}): GoalForecast => ({
  goalId: 'Trip', ready: false, full: '2027-06', late: 0, short: 0, missed: false, ...over,
});
const months = (...names: string[]) => names.map((month) => ({ month, amount: 100 }));
const pot = {
  options: [{ kind: 'account', id: 's', name: 'Savings', amount: 1500, counted: true }],
} as unknown as SavingsPot;

beforeEach(() => {
  i18n.setLocale('en');
  localStorage.setItem('priperfin_currency', 'EUR');
});

describe('the average', () => {
  it('has no cents', () => {
    expect(whole(1234.56)).toBe('€1,235');
    expect(whole(-80)).toBe('−€80');
    expect(whole(0)).toBe('€0');
  });

  it('says whether money comes in, goes out or does neither', () => {
    expect(paceTitle(249.6)).toBe('You save about €250 a month');
    expect(paceTitle(-120)).toBe('You take out about €120 a month more than you put in');
    expect(paceTitle(0.4)).toBe('Nothing stays in your savings at the moment');
    expect(paceTitle(-0.4)).toBe('Nothing stays in your savings at the moment');
  });

  it('says where it comes from, with the first year only when it is another', () => {
    expect(paceBasis({ months: months('2026-06', '2026-07', '2026-11') }, pot))
      .toBe('The average of what really reached Savings from June to November 2026.');
    expect(paceBasis({ months: months('2025-12', '2026-01', '2026-02') }, pot))
      .toBe('The average of what really reached Savings from December 2025 to February 2026.');
  });

  it('names months in the language of the screen', () => {
    i18n.setLocale('es');
    expect(monthName('2027-01')).toBe('enero de 2027');
    expect(monthName('2027-01', 'long', false)).toBe('enero');
  });
});

describe('what it means for all goals', () => {
  it('says nothing when none is left to fill', () => {
    expect(paceVerdict({ goals: [], enough: null })).toBeNull();
  });

  it('says so when all are in time', () => {
    expect(paceVerdict({ goals: [forecast()], enough: 100 }))
      .toEqual({ text: 'If it goes on like this, every goal is full in time.', missed: false });
  });

  it('does not call one that never fills in time, even without a date', () => {
    expect(paceVerdict({ goals: [forecast({ full: null })], enough: null })).toBeNull();
  });

  it('counts the ones that are not, and says what would be enough', () => {
    const late = forecast({ late: 3, missed: true });
    expect(paceVerdict({ goals: [late, forecast()], enough: 310.2 })).toEqual({
      text: 'If it goes on like this, 1 goal is not ready in time. Filling the nearest date first, €311 a month would be enough for all.',
      missed: true,
    });
    expect(paceVerdict({ goals: [late, late], enough: null }))
      .toEqual({ text: 'If it goes on like this, 2 goals are not ready in time.', missed: true });
  });
});

describe('what it means for one goal', () => {
  it('names the month, and how late that is', () => {
    expect(forecastText(forecast())).toBe('At your pace: full in June 2027');
    expect(forecastText(forecast({ late: 1 }))).toBe('At your pace: full in June 2027, 1 month late');
    expect(forecastText(forecast({ late: 3 }))).toBe('At your pace: full in June 2027, 3 months late');
  });

  it('says so when the money is there and only has to be divided', () => {
    expect(forecastText(forecast({ ready: true }))).toBe('Full once you divide what you have saved');
  });

  it('says what a payment lacks on its day, whenever it would be full', () => {
    expect(forecastText(forecast({ full: null, short: 420.3 }))).toBe('At your pace: €421 short on the day');
  });

  it('says when it never is', () => {
    expect(forecastText(forecast({ full: null }))).toBe('At your pace: never full');
  });
});
