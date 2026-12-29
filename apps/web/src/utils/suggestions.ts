import type {
  BudgetSuggestion,
  CategorySuggestion,
  DivisionSuggestion,
  GoalPaidSuggestion,
  RuleSuggestion,
  Suggestion,
  SuggestionReason,
  Suggestions,
} from '../api/client';
import { en } from '../i18n/en';
import { i18n } from '../i18n/i18n';
import { budgetLabel } from './budgets';
import { countText as divided, partsText, ruleName, splitsText } from './divisions';
import { askText, type PaidQuestion } from './goal-payments';
import { monthName, whole } from './savings-pace';
import { effectText, questionText } from './loans';
import { namesText } from './ownership';
import { writtenText } from './payees';
import { formatDay, money, todayHere } from './recurring';
import { sharesText } from './savings';
import { titleOf } from './titles';

/** How suggestions read, wherever they are shown. */

const t = (key: string, params?: Record<string, string | number>) =>
  i18n.t(`suggestions.${key}`, params);

/** `key_one` for one, `key` with `{n}` for any other number. */
export const countText = (key: string, n: number, params: Record<string, string> = {}) =>
  n === 1 ? t(`${key}_one`, params) : t(key, { n, ...params });

export interface NamedCategory {
  id: string;
  name: string;
  icon?: string | null;
  type?: string;
  parentId?: string | null;
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** What a merchant category code stands for: "supermarkets". */
export function shopsText(code: string): string {
  return `c${code}` in en.suggestions.shops ? t(`shops.c${code}`) : t('shops_unknown', { code });
}

const nameOf = (categories: NamedCategory[], id: string | null) =>
  categories.find((c) => c.id === id)?.name ?? i18n.t('common.uncategorized');

export function reasonText(because: SuggestionReason): string {
  const { kind, text, agree, total } = because;
  switch (kind) {
    case 'rule':
      return t('because_rule', { text });
    case 'payee':
      return t(agree === total ? 'because_always' : 'because_mostly', { agree, total });
    case 'mcc':
      return t('because_mcc', { shops: shopsText(text), agree, total });
    default:
      return t(`because_${kind}`, { text, agree, total });
  }
}

/** The name a new category starts with; the user can change it. */
export function newCategoryName(s: CategorySuggestion): string {
  if (s.name) return s.name;
  return s.basis?.kind === 'mcc' ? capital(shopsText(s.basis.text)) : '';
}

/** What a new rule is called: "supermarkets → Groceries". */
export function newRuleName(s: RuleSuggestion | DivisionSuggestion, categories: NamedCategory[]): string {
  if ('parts' in s) return ruleName(s.text ?? '', s.parts, categories);
  const what = s.field === 'mcc' ? shopsText(s.text!) : s.text!;
  return `${what} → ${nameOf(categories, s.categoryId)}`.slice(0, 100);
}

function describeBudget(s: BudgetSuggestion, category: string) {
  const yearly = s.period === 'YEARLY';
  const params = {
    category,
    amount: budgetLabel(s.amount, s.period, money),
    current: budgetLabel(s.current, s.kind === 'budget-yearly' ? 'MONTHLY' : s.period, money),
    typical: money(s.typical),
    count: s.count,
    months: s.months,
  };
  switch (s.kind) {
    case 'budget-new':
      return {
        title: t('budget_new', params),
        detail: t(yearly ? 'budget_new_yearly_detail' : 'budget_new_detail', params),
      };
    case 'budget-yearly':
      return { title: t('budget_yearly', params), detail: t('budget_yearly_detail', params) };
    default: {
      const key = s.kind === 'budget-raise' ? 'budget_raise' : 'budget_lower';
      return {
        title: t(key, { ...params, amount: money(s.amount), current: money(s.current ?? 0) }),
        detail: yearly
          ? t('budget_year_detail', params)
          : t(`${key}_detail`, { ...params, amount: money(s.amount) }),
      };
    }
  }
}

/** Asked in the same words as on Goals. */
export const paidQuestion = (s: GoalPaidSuggestion): PaidQuestion => ({
  goalId: s.goalId,
  name: s.goal,
  kind: s.for,
  payment: s.payment,
  amount: s.payment.amount,
  saved: s.savedAmount,
});

/** What is suggested and why, in two lines. */
export function describe(
  s: Suggestion,
  categories: NamedCategory[],
): { icon: string; title: string; detail: string } {
  if (s.kind === 'savings-division') {
    return {
      icon: '🐷',
      title: t('savings_title', { amount: money(s.amount) }),
      detail: t(s.left > 0 ? 'savings_detail_left' : 'savings_detail', { shares: sharesText(s.shares), left: money(s.left) }),
    };
  }
  if (s.kind === 'goal-paid') return { icon: '🐷', ...askText(paidQuestion(s), todayHere()) };
  if (s.kind === 'goal-new') {
    const { kind, name, amount, due } = s.for;
    return {
      icon: '🐷',
      title: t(`goal_new_${kind}`, { name, amount: money(amount) }),
      detail: t(`goal_new_${kind}_detail`, { date: formatDay(due, todayHere()) }),
    };
  }
  if (s.kind === 'investment-payment') {
    const { amount, date } = s.transaction;
    return {
      icon: '📈',
      title: t(amount < 0 ? 'investment_in' : 'investment_out', { amount: money(amount), investment: s.investment }),
      detail: t('investment_detail', { text: titleOf(s.transaction), date: formatDay(date, new Date().toISOString().slice(0, 10)) }),
    };
  }
  if (s.kind === 'loan-repayment') {
    const { repayment: q } = s;
    return {
      icon: '📉',
      title: `${s.loan}: ${questionText(q, new Date().toISOString().slice(0, 10))}`,
      detail: [
        titleOf(q) && `${titleOf(q)}.`,
        t('repayment_detail', { lower: effectText(q, 'LOWER'), sooner: effectText(q, 'SOONER') }),
        q.guess && q.from !== 'typed' && t(q.guess === 'LOWER' ? 'repayment_fits_lower' : 'repayment_fits_sooner'),
      ].filter(Boolean).join(' '),
    };
  }
  if (s.kind === 'loan-payments') {
    return {
      icon: '📉',
      title: countText('loan', s.transactions.length, { loan: s.loan }),
      detail: t('loan_detail'),
    };
  }
  if (s.kind === 'asset-costs') {
    const { asset, names } = s;
    return {
      icon: s.assetKind === 'HOME' ? '🏠' : s.assetKind === 'CAR' ? '🚗' : '💎',
      title: t(names.length === 1 ? 'asset_costs_one' : 'asset_costs', { asset, names: namesText(names) }),
      detail: t('asset_costs_detail', { asset }),
    };
  }
  if (s.kind === 'exceptional') {
    const { amount, date } = s.transaction;
    const params = {
      text: titleOf(s.transaction),
      date: formatDay(date, todayHere()),
      usual: whole(Math.round(s.usual)),
      monthly: whole(Math.round(s.monthly)),
    };
    return {
      icon: '✨',
      title: t('exceptional_title', { amount: money(amount) }),
      detail: [t(amount < 0 ? 'exceptional_out' : 'exceptional_in', params), s.unsure && t('exceptional_unsure')].filter(Boolean).join(' '),
    };
  }
  if (s.kind === 'cash-wallet') {
    return {
      icon: '👛',
      title: t('cash_title', { amount: money(s.amount), n: s.withdrawals }),
      detail: t('cash_detail', { month: monthName(s.since.slice(0, 7)) }),
    };
  }
  if (s.kind === 'payee-new') {
    const list = writtenText(s);
    return {
      icon: '🏪',
      title: t('names_title', { name: s.name }),
      detail: t(s.words.length ? 'names_detail' : 'names_account', { list, count: s.payments }),
    };
  }
  if (s.kind === 'divide') {
    const [first] = s.transactions;
    const params = {
      rule: s.rule.name,
      amount: money(first.amount),
      typical: money(s.typical ?? 0),
      parts: splitsText(first.splits ?? [], categories),
    };
    const when = `${titleOf(first)}, ${formatDay(first.date, todayHere())}`;
    if (!s.unusual) {
      return {
        icon: '🔀',
        title: countText('divide', s.transactions.length, params),
        detail: s.transactions.length === 1 ? `${when}: ${params.parts}.` : t('divide_detail', params),
      };
    }
    return {
      icon: '🔀',
      title: t(first.splits ? 'divide_unusual' : 'divide_short', params),
      detail: [`${when}.`, t(first.splits ? 'divide_unusual_detail' : 'divide_short_detail', params)].join(' '),
    };
  }
  if ('parts' in s) {
    const params = {
      what: t('quoted', { text: s.text ?? '' }),
      rule: s.rule?.name ?? '',
      parts: partsText(s.parts, categories),
      agree: s.agree,
      total: s.total,
    };
    const key = s.kind.replace('-', '_');
    return { icon: '🔀', title: t(key, params), detail: t(`${key}_detail`, params) };
  }
  const category = nameOf(categories, s.kind.startsWith('category-') ? null : (s as { categoryId: string | null }).categoryId);
  const iconOf = (id: string | null) => categories.find((c) => c.id === id)?.icon || '🏷️';

  switch (s.kind) {
    case 'categorise':
      return { icon: iconOf(s.categoryId), title: `${s.payee} → ${category}`, detail: reasonText(s.because) };

    case 'rule-new': {
      const what = s.field === 'mcc' ? shopsText(s.text!) : t('quoted', { text: s.text! });
      return {
        icon: iconOf(s.categoryId),
        title: t('rule_new', { what, category }),
        detail: t(s.agree === s.total ? 'rule_new_always' : 'rule_new_detail', { agree: s.agree, total: s.total }),
      };
    }
    case 'rule-automatic':
    case 'rule-category':
    case 'rule-corrected':
    case 'rule-unused': {
      const from = nameOf(categories, s.rule?.categoryId ?? null);
      const params = {
        rule: s.rule?.name ?? '',
        from,
        category: s.kind === 'rule-automatic' ? from : category,
        agree: s.agree,
        total: s.total,
      };
      const key = s.kind.replace('-', '_');
      const title = s.kind === 'rule-corrected' || s.kind === 'rule-unused' ? 'rule_off' : key;
      return {
        icon: iconOf(s.categoryId ?? s.rule?.categoryId ?? null),
        title: t(title, params),
        detail: t(`${key}_detail`, params),
      };
    }

    case 'budget-new':
    case 'budget-raise':
    case 'budget-lower':
    case 'budget-yearly':
      return { icon: iconOf(s.categoryId), ...describeBudget(s, category) };

    default: {
      const key = s.kind.replace('-', '_');
      const params = {
        what: s.name ? t('quoted', { text: s.name }) : shopsText(s.basis?.text ?? ''),
        from: nameOf(categories, s.fromId),
        into: nameOf(categories, s.intoId),
        payments: countText('payments', s.transactionIds.length),
        amount: money(s.amount),
        share: Math.round((s.share ?? 0) * 100),
      };
      return { icon: iconOf(s.fromId), title: t(key, params), detail: t(`${key}_detail`, params) };
    }
  }
}

/** What to say once it is accepted. */
export function doneText(s: Suggestion, transactions: number): string {
  if (s.kind === 'categorise') return countText('done_categorised', transactions);
  if (s.kind === 'divide') return divided('divided', transactions);
  if (s.kind === 'rule-new' || s.kind === 'rule-divide') return t('done_rule');
  if (s.kind.startsWith('rule-')) return t('done_rule_change');
  if (s.kind.startsWith('budget-')) return t('done_budget');
  if (s.kind === 'savings-division') return i18n.t('savings.divided');
  if (s.kind === 'goal-new') return t('done_goal');
  if (s.kind === 'goal-paid') return i18n.t('goal_payments.done');
  if (s.kind === 'investment-payment') return t('done_investment');
  if (s.kind === 'loan-payments') return t('done_loan');
  if (s.kind === 'loan-repayment') return t('done_repayment');
  if (s.kind === 'asset-costs') return t('done_asset_costs');
  if (s.kind === 'payee-new') return t('done_names');
  if (s.kind === 'exceptional') return i18n.t('exceptional.saved');
  return t(s.kind === 'category-merge' ? 'done_merge' : 'done_category');
}

/** The suggested category of each transaction, for the rows they are in. */
export function byTransaction(suggestions: Suggestions | null) {
  const map = new Map<string, { key: string; categoryId: string; reason: string }>();
  for (const s of suggestions?.categorise ?? []) {
    const value = { key: s.key, categoryId: s.categoryId, reason: reasonText(s.because) };
    for (const { id } of s.transactions) map.set(id, value);
  }
  return map;
}
