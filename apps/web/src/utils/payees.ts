import type { NameSuggestion, PayeeDetails, PayeeList, PayeePreview } from '../api/client';
import { i18n } from '../i18n/i18n';
import { formatDay, money } from './recurring';
import { isIncome, net, netOf } from './search';

/** How shops, companies and people read, wherever they are shown. */

const t = (key: string, params?: Record<string, string | number>) => i18n.t(`payees.${key}`, params);

export const countText = (key: string, count: number, params: Record<string, string | number> = {}) =>
  t(count === 1 ? `${key}_one` : key, { count, ...params });

/** The page of the one a payment was with; null for one between own accounts. */
export function payeeLink(of: { id?: string | null; key?: string | null }): string | null {
  if (of.id) return `payee?${new URLSearchParams({ id: of.id })}`;
  return of.key ? `payee?${new URLSearchParams({ key: of.key })}` : null;
}

/** Without accents and capitals, as the server compares them. */
export const plain = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

/** Those with all the words typed in, in their name or in what they go by. */
export function findPayees({ payees, unnamed }: PayeeList, text: string): Pick<PayeeList, 'payees' | 'unnamed'> {
  const words = plain(text).split(/\s+/).filter(Boolean);
  const has = (...texts: string[]) => {
    const all = plain(texts.join(' '));
    return words.every((w) => all.includes(w));
  };
  return words.length
    ? {
        payees: payees.filter((p) => has(p.name, ...p.words, ...p.ibans)),
        unnamed: unnamed.filter((p) => has(p.name)),
      }
    : { payees, unnamed };
}

/** "34 payments, the last on 12 Dec". */
export const usesText = ({ payments, last }: { payments: number; last: string | null }, today: string) =>
  last ? countText('uses', payments, { date: formatDay(last, today) }) : t('uses_none');

/** What it all came to, and what that is. */
export function totalText(d: Pick<PayeeDetails, 'paid' | 'received'>): { amount: string; label: string } {
  const income = isIncome(d);
  const back = income ? d.paid : d.received;
  return {
    amount: net(netOf(d, income)),
    label: i18n.t(`search.${income ? 'received' : 'paid'}${back ? '_net' : ''}`, { back: money(back) }),
  };
}

/** "about twice a month"; null when there are too few to say. */
export function howOften(usual: PayeeDetails['usual']): string | null {
  if (!usual) return null;
  const { count, months } = usual;
  if (months < 12 && count < 3) return null;
  const perMonth = count / months;
  const perWeek = perMonth / 4.35;
  if (perWeek >= 1.5) return t('often_week', { count: Math.round(perWeek) });
  if (perWeek >= 0.8) return t('often_week_one');
  if (perMonth >= 1.5) return t('often_month', { count: Math.round(perMonth) });
  if (perMonth >= 0.75) return t('often_month_one');
  const every = Math.round(1 / perMonth);
  return every >= 11 ? t('often_year') : t('often_months', { count: every });
}

/** What a payment there usually is: what to call it, and how much. */
export const usualText = (usual: NonNullable<PayeeDetails['usual']>) => ({
  label: t(usual.steady && usual.count > 1 ? 'each_time' : 'usually'),
  amount: usual.steady ? money(usual.amount) : t('about', { amount: money(usual.amount) }),
});

/** Which payments the words typed in would stand for. */
export function previewText({ payments, texts }: PayeePreview): string {
  if (!payments) return t('preview_none');
  const shown = texts.slice(0, 3).map(({ description }) => t('quoted', { text: description }));
  return `${countText('preview', payments)}: ${shown.join(', ')}${texts.length > shown.length ? '…' : ''}`;
}

/** “Super Sol Madrid”, “Super Sol Toledo” and 2 more. */
export function writtenText({ shown }: Pick<NameSuggestion, 'shown'>, most = 3): string {
  const listed = shown.slice(0, shown.length > most ? most - 1 : most).map((text) => t('quoted', { text }));
  const more = shown.length - listed.length;
  if (more) return t('and_more', { list: listed.join(', '), count: more });
  return listed.length > 1
    ? t('and', { list: listed.slice(0, -1).join(', '), last: listed[listed.length - 1] })
    : listed.join('');
}
