import type {
  RecurringCadence,
  RecurringCategory,
  RecurringInput,
  RecurringOverview,
  RecurringPayment,
  RecurringSuggestion,
} from '../api/client';
import { i18n } from '../i18n/i18n';
import { currencySymbol, getStoredCurrency } from './currency';
import { GOAL_SAVINGS, UNCATEGORIZED } from './simulator-engine';
import { bankText } from './titles';

/** How recurring payments read, shared by their screen and the Expenses one. */

export const CADENCES: RecurringCadence[] = [
  'WEEKLY',
  'BIWEEKLY',
  'MONTHLY',
  'BIMONTHLY',
  'QUARTERLY',
  'SEMIANNUAL',
  'YEARLY',
];

const t = (key: string, params?: Record<string, string | number>) =>
  i18n.t(`recurring.${key}`, params);

export const cadenceLabel = (cadence: RecurringCadence) => t(`cadence_${cadence}`);

export function money(value: number): string {
  return `${currencySymbol(getStoredCurrency())}${Math.abs(value).toLocaleString(i18n.getLocale(), {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/** "5 Jan", with the year when it is too far from `today` to be obvious. */
export function formatDay(day: string, today: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString(i18n.getLocale(), {
    day: 'numeric',
    month: 'short',
    ...(day.slice(0, 4) === today.slice(0, 4) || Math.abs(daysBetween(today, day)) < 180 ? {} : { year: 'numeric' }),
    timeZone: 'UTC',
  });
}

/** The day here, but never one the server, which counts in UTC, has yet to start. */
export function todayHere(now = new Date()): string {
  const here = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const there = now.toISOString().slice(0, 10);
  return here < there ? here : there;
}

/** Whole days from `from` to `to`; negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export interface PaymentStatus {
  /** `bad` and `warn` ask for a decision; `none` is just information. */
  tone: 'bad' | 'warn' | 'none';
  label: string;
  /** What happened and what can be done about it, when there is a decision. */
  detail?: string;
}

/** The one thing to say about a payment, the most pressing first. */
export function paymentStatus(p: RecurringPayment, today: string): PaymentStatus {
  const day = (d: string) => formatDay(d, today);
  if (p.status === 'ENDED') {
    if (p.chargedAfterEnd) {
      const params = { date: day(p.chargedAfterEnd.date), amount: money(p.chargedAfterEnd.amount) };
      return { tone: 'bad', label: t('status_charged_again', params), detail: t('detail_charged_again', params) };
    }
    return { tone: 'none', label: t('status_ended', { date: day(p.endedAt ?? today) }) };
  }
  if (p.state === 'stopped') {
    const last = p.payments[0];
    return {
      tone: 'bad',
      label: last ? t('status_stopped', { date: day(last.date) }) : t('status_late', { date: day(p.dueDate) }),
      detail: t('detail_stopped'),
    };
  }
  if (p.state === 'late') {
    return {
      tone: 'bad',
      label: t('status_late', { date: day(p.dueDate) }),
      detail: t('detail_late', { date: day(p.dueDate) }),
    };
  }
  if (p.priceChange) {
    const { from, to, date } = p.priceChange;
    return {
      tone: 'warn',
      label: t(to > from ? 'status_price_up' : 'status_price_down', { from: money(from), to: money(to) }),
      detail: t('detail_price', { from: money(from), to: money(to), date: day(date) }),
    };
  }
  if (p.state === 'due' && p.dueDate < today) {
    return { tone: 'none', label: t('status_waiting', { date: day(p.dueDate) }) };
  }
  return { tone: 'none', label: dueLabel(p.dueDate, today) };
}

export function dueLabel(date: string, today: string): string {
  const days = daysBetween(today, date);
  if (days === 0) return t('due_today');
  if (days === 1) return t('due_tomorrow');
  return t('due_on', { date: formatDay(date, today) });
}

const RANK = { bad: 0, warn: 1, none: 2 };

/** What needs a decision first, then by when it is due; ended ones last. */
export function sortPayments(payments: RecurringPayment[], today: string): RecurringPayment[] {
  const key = (p: RecurringPayment) => {
    const { tone } = paymentStatus(p, today);
    return RANK[tone] + (p.status === 'ENDED' && tone === 'none' ? 1 : 0);
  };
  return [...payments].sort(
    (a, b) => key(a) - key(b) || a.dueDate.localeCompare(b.dueDate) || a.name.localeCompare(b.name),
  );
}

export function needsAttention(p: RecurringPayment, today: string): boolean {
  return paymentStatus(p, today).tone !== 'none';
}

/** Whether there is anything about recurring payments to show elsewhere. */
export function hasRecurring(o: RecurringOverview | null): o is RecurringOverview {
  return !!o && (o.payments.length > 0 || o.suggestions.length > 0);
}

export function categoryText(c: Pick<RecurringCategory, 'name' | 'parentName'> | null): string {
  if (!c) return i18n.t('common.uncategorized');
  return c.parentName ? `${c.parentName} › ${c.name}` : c.name;
}

/** Where the Simulator's averages count spending in this category. */
export function simulatorCategory(c: RecurringCategory | null): { category: string; subcategory?: string } {
  if (!c) return { category: UNCATEGORIZED };
  if (c.type === 'GOAL') return { category: GOAL_SAVINGS };
  return c.parentName ? { category: c.parentName, subcategory: c.name } : { category: c.name };
}

/** The editor's fields. `amount` is text while it is being typed. */
export interface RecurringDraft {
  /** Set when changing one that exists. */
  id?: string;
  name: string;
  cadence: RecurringCadence;
  amount: string;
  amountVaries: boolean;
  /** One of its due dates. */
  anchorDate: string;
  matchText: string;
  matchIban: string | null;
}

export const emptyDraft = (today: string): RecurringDraft => ({
  name: '',
  cadence: 'MONTHLY',
  amount: '',
  amountVaries: false,
  anchorDate: today,
  matchText: '',
  matchIban: null,
});

/** The description less the references and dates at its end that change every time. */
function payeeName(description: string): string {
  const words = description.trim().split(/\s+/);
  while (words.length > 1 && /^\W*$|\d.*\d/.test(words[words.length - 1])) words.pop();
  return words.join(' ').slice(0, 100);
}

export function draftFromTransaction(tx: {
  date: string;
  amount: number | string;
  description: string;
  title?: string;
  counterpartyIban?: string | null;
}): RecurringDraft {
  return {
    name: bankText(tx) ? tx.title! : payeeName(tx.description),
    cadence: 'MONTHLY',
    amount: Math.abs(Number(tx.amount) || 0).toFixed(2),
    amountVaries: false,
    anchorDate: String(tx.date).slice(0, 10),
    matchText: tx.description.trim().slice(0, 200),
    matchIban: tx.counterpartyIban ?? null,
  };
}

export function draftFromPayment(p: RecurringPayment): RecurringDraft {
  return {
    id: p.id,
    name: p.name,
    cadence: p.cadence,
    amount: p.amount.toFixed(2),
    amountVaries: p.amountVaries,
    anchorDate: p.nextDate,
    matchText: p.matchText ?? '',
    matchIban: p.matchIban,
  };
}

const parseAmount = (text: string) => Math.round(Number(text.replace(',', '.')) * 100) / 100;

export function draftIsValid(d: RecurringDraft): boolean {
  const amount = parseAmount(d.amount);
  return !!d.name.trim() && Number.isFinite(amount) && amount > 0 && /^\d{4}-\d{2}-\d{2}$/.test(d.anchorDate);
}

export function toInput(d: RecurringDraft): RecurringInput {
  return {
    name: d.name.trim(),
    cadence: d.cadence,
    amount: parseAmount(d.amount),
    amountVaries: d.amountVaries,
    anchorDate: d.anchorDate,
    ...(d.matchText.trim() ? { matchText: d.matchText.trim() } : {}),
    ...(d.matchIban ? { matchIban: d.matchIban } : {}),
  };
}

/**
 * Only what the user changed. Sending the amount says the price is right as it
 * is, which settles a price change; sending the date moves the schedule.
 */
export function changedInput(before: RecurringDraft, after: RecurringDraft) {
  const { matchIban: _before, ...was } = { matchText: '', ...toInput(before) };
  const { matchIban: _after, ...now } = { matchText: '', ...toInput(after) };
  return Object.fromEntries(
    Object.entries(now).filter(([k, v]) => v !== was[k as keyof typeof was]),
  ) as Partial<typeof now>;
}

export function suggestionInput(s: RecurringSuggestion): RecurringInput {
  return {
    name: s.name,
    cadence: s.cadence,
    amount: s.amount,
    amountVaries: s.amountVaries,
    anchorDate: s.anchorDate,
    ...(s.matchText ? { matchText: s.matchText } : {}),
    ...(s.matchIban ? { matchIban: s.matchIban } : {}),
  };
}
