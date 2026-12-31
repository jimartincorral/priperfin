import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AssetKind,
  CategorizationRule,
  Prisma,
  RuleMode,
  Transaction,
} from '../generated/client';
import { AssetCostsService } from '../assets/asset-costs.service';
import type { AssetCostsDto } from '../assets/asset-costs.dto';
import { CashService } from '../cash/cash.service';
import {
  dismissedPaymentKey,
  InvestmentsService,
} from '../investments/investments.service';
import { LoansService, RepaymentQuestion } from '../loans/loans.service';
import {
  PayeeBook,
  SOURCE_SELECT,
  sourceOf,
  type SourceRow,
} from '../payees/payee-names';
import type { NameSuggestion } from '../payees/payee-suggestions';
import { PayeesService } from '../payees/payees.service';
import { PrismaService } from '../prisma/prisma.service';
import { BudgetsService } from '../budgets/budgets.service';
import { addMonths, monthOf, round2 } from '../budgets/budget-engine';
import {
  Divided,
  DivisionsService,
  factsOf,
  LEFT_WHOLE,
  LEFT_WHOLE_UP_TO,
} from '../rules/divisions.service';
import { RuleEvaluatorService } from '../rules/rule-evaluator.service';
import { RulesService } from '../rules/rules.service';
import { Payable, Payment } from '../savings-goals/goal-payments';
import {
  goalKey,
  GoalPaymentsService,
} from '../savings-goals/goal-payments.service';
import { Division } from '../savings-goals/savings-division';
import {
  DIVISION_KEY,
  SavingsPotService,
} from '../savings-goals/savings-pot.service';
import {
  DividedEntry,
  DividingFacts,
  DivisionChange,
  NewDivision,
  partsKey,
  reviewDivisions,
  suggestDivisions,
} from './division-suggestions';
import {
  Entry,
  History,
  payeeLabel,
  Prediction,
  Reason,
  payeeOf,
} from './history';
import {
  conditionsKey,
  NewRule,
  reviewRules,
  RuleChange,
  RuleFacts,
  suggestNewRules,
} from './rule-suggestions';
import { BudgetSuggestion, suggestBudgets } from './budget-suggestions';
import {
  ExceptionalSuggestion,
  suggestExceptional,
} from './exceptional-suggestions';
import {
  CategoryFacts,
  CategorySuggestion,
  suggestCategories,
} from './category-suggestions';
import { payeeName } from '../recurring/recurring-engine';
import { RecurringService } from '../recurring/recurring.service';
import { AcceptItemDto, CategorisedDto } from './suggestions.dto';

/** How far back choices are looked at. */
const HISTORY_MONTHS = 24;
/** What was right to turn down in spring can be worth asking in autumn. */
const BUDGET_SNOOZE_MONTHS = 6;
/** Or until more money arrives; see SavingsPotService. */
const SAVINGS_SNOOZE_DAYS = 30;
/** Prisma turns `in` lists into query parameters, and SQLite limits those. */
const CHUNK = 500;

export interface CategoriseSuggestion {
  key: string;
  kind: 'categorise';
  /** What the payee is called. */
  payee: string;
  categoryId: string;
  because: Reason;
  transactions: {
    id: string;
    date: string;
    amount: number;
    description: string;
  }[];
}

type Keyed<T> = T & { key: string };

/** A payment that looks like one into, or out of, an investment. */
export interface InvestmentSuggestion {
  kind: 'investment-payment';
  investmentId: string;
  investment: string;
  transaction: {
    id: string;
    date: string;
    amount: number;
    description: string;
  };
}

/** Payments that look like the ones of a loan. */
export interface LoanSuggestion {
  kind: 'loan-payments';
  loanId: string;
  loan: string;
  transactions: {
    id: string;
    date: string;
    amount: number;
    description: string;
  }[];
}

/** An early repayment that needs an answer: what did it change? */
export interface RepaymentSuggestion {
  kind: 'loan-repayment';
  loanId: string;
  loan: string;
  repayment: RepaymentQuestion;
}

/** How new savings could be divided between the goals. */
export type SavingsSuggestion = Division & {
  kind: 'savings-division';
  /** What there is to divide. */
  amount: number;
};

/** A goal for the last payment of a loan, or for a bill that comes seldom. */
export interface GoalSuggestion {
  kind: 'goal-new';
  for: Pick<Payable, 'kind' | 'id' | 'name' | 'amount' | 'due'>;
}

/** What probably is a cost of a home or car nothing was said about yet. */
export interface AssetCostsSuggestion {
  kind: 'asset-costs';
  assetId: string;
  asset: string;
  assetKind: AssetKind;
  /** The categories and bills it is about. */
  names: string[];
  costs: AssetCostsDto;
}

/** Cash is taken out, and nobody says what it goes on. It is answered under
 * Cash: whose it is, only the user knows. */
export interface CashSuggestion {
  kind: 'cash-wallet';
  withdrawals: number;
  amount: number;
  since: string;
}

/** Payments a rule would divide, but not without asking: it only suggests, or
 * they are of an unusual size. */
export interface DivideSuggestion {
  kind: 'divide';
  rule: { id: string; name: string };
  unusual: boolean;
  /** What such a payment usually is, signed. */
  typical: number | null;
  /** `splits` is null when its fixed amounts are more than the payment. */
  transactions: Omit<Divided, 'usual'>[];
}

/** What a goal was saving for looks paid. */
export interface GoalPaidSuggestion {
  kind: 'goal-paid';
  for: Payable['kind'];
  goalId: string;
  goal: string;
  savedAmount: number;
  payment: Payment;
}

/** One that says nothing about a usual month, to be left out of averages. */
export type ExceptionalPayment = Omit<ExceptionalSuggestion, 'transaction'> & {
  transaction: ExceptionalSuggestion['transaction'] & { description: string };
};

export interface Suggestions {
  savings: Keyed<SavingsSuggestion | GoalSuggestion | GoalPaidSuggestion>[];
  categorise: CategoriseSuggestion[];
  divide: Keyed<DivideSuggestion>[];
  rules: Keyed<
    (NewRule | RuleChange | NewDivision | DivisionChange) & {
      /** The rule to change, and where it puts transactions now. */
      rule: { name: string; categoryId: string | null } | null;
    }
  >[];
  budgets: Keyed<BudgetSuggestion>[];
  exceptional: Keyed<ExceptionalPayment>[];
  categories: Keyed<CategorySuggestion>[];
  names: Keyed<NameSuggestion>[];
  investments: Keyed<InvestmentSuggestion>[];
  loans: Keyed<LoanSuggestion | RepaymentSuggestion>[];
  assets: Keyed<AssetCostsSuggestion>[];
  cash: Keyed<CashSuggestion>[];
  /** Suggestions, not transactions: one payee is one decision. */
  total: number;
}

/** What is known of a transaction, and what says who it was with. */
type Loaded = DividedEntry &
  SourceRow & {
    /** All of it, or a part. */
    exceptional: boolean;
    /** Belongs to a loan or is kept in a wallet. */
    booked: boolean;
  };

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

function monthsBefore(now: Date, months: number): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months, 1),
  );
}

const daysFrom = (now: Date, days: number) =>
  new Date(now.getTime() + days * 24 * 60 * 60 * 1000);

/**
 * One after the other, with room for other requests in between. SQLite answers
 * at once, so all together they would hold the server until the last is done.
 */
async function inTurn<T extends unknown[]>(parts: {
  [K in keyof T]: () => Promise<T[K]>;
}): Promise<T> {
  const done: unknown[] = [];
  for (const part of parts) {
    done.push(await part());
    await new Promise((resolve) => setImmediate(resolve));
  }
  return done as T;
}

function chunks<T>(list: T[]): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < list.length; i += CHUNK) {
    result.push(list.slice(i, i + CHUNK));
  }
  return result;
}

const categoriseKey = (payee: string, categoryId: string) =>
  `categorise|${payee}|${categoryId}`;
const newRuleKey = (conditionsJson: string, categoryId: string | null) =>
  `rule-new|${conditionsKey(conditionsJson)}|${categoryId}`;
const ruleKey = (s: NewRule | RuleChange | NewDivision | DivisionChange) => {
  switch (s.kind) {
    case 'rule-new':
      return newRuleKey(s.conditionsJson, s.categoryId);
    case 'rule-divide':
      return `${s.kind}|${conditionsKey(s.conditionsJson)}|${partsKey(s.parts)}`;
    case 'rule-parts':
      return `${s.kind}|${s.ruleId}|${partsKey(s.parts)}`;
    default:
      return `${s.kind}|${s.ruleId}|${s.categoryId ?? ''}`;
  }
};
const budgetKey = (s: BudgetSuggestion) => `${s.kind}|${s.categoryId}`;
const categoryKey = (s: CategorySuggestion) =>
  [s.kind, s.fromId ?? '', s.basis?.kind ?? '', s.basis?.text ?? ''].join('|');

const EXCEPTIONAL_KEY = 'exceptional|';
const ASSET_COSTS_KEY = 'asset-costs|';
const CASH_KEY = 'cash-wallet';
/** Then the loan's id, and the payment's or the change's. */
const REPAYMENT_KEY = 'loan-repayment|';

/**
 * Works out what could be improved from the transactions, every time it is
 * asked: an import, an edit or a new rule can never leave a stale suggestion
 * behind. Only what the user turned down is stored.
 */
@Injectable()
export class SuggestionsService {
  constructor(
    private prisma: PrismaService,
    private evaluator: RuleEvaluatorService,
    private rules: RulesService,
    private budgets: BudgetsService,
    private investments: InvestmentsService,
    private loans: LoansService,
    private savingsPot: SavingsPotService,
    private goalPayments: GoalPaymentsService,
    private assetCosts: AssetCostsService,
    private cash: CashService,
    private payees: PayeesService,
    private divisions: DivisionsService,
    private recurring: RecurringService,
  ) {}

  private matches = (conditionsJson: string, entry: Entry) =>
    this.evaluator.matchesConditions(
      {
        ...entry,
        merchantCategoryCode: entry.mcc,
      } as unknown as Transaction,
      conditionsJson,
    );

  private async load(profileId: string, now: Date) {
    const [transactions, rules, categories, dismissed, declined, book] =
      await Promise.all([
        this.prisma.transaction.findMany({
          where: {
            profileId,
            isTransfer: false,
            OR: [
              { date: { gte: monthsBefore(now, HISTORY_MONTHS) } },
              { categoryId: null },
            ],
            // Cash nobody explained asks for that, not for a category.
            NOT: { cashKey: { not: null }, categoryId: null },
          },
          select: {
            ...SOURCE_SELECT,
            id: true,
            date: true,
            amount: true,
            notes: true,
            account: { select: { name: true } },
            merchantCategoryCode: true,
            categoryId: true,
            suggestedByRuleId: true,
            dividedByRuleId: true,
            createdAt: true,
            exceptional: true,
            loanId: true,
            cashKey: true,
            splits: {
              select: {
                amount: true,
                exceptional: true,
                categoryId: true,
                costObjectId: true,
                description: true,
              },
            },
          },
        }),
        this.prisma.categorizationRule.findMany({
          where: { profileId },
          include: { parts: { orderBy: { position: 'asc' } } },
        }),
        this.prisma.category.findMany({
          where: { profileId },
          include: {
            _count: {
              select: { children: true, savingsGoals: true, cashWallets: true },
            },
          },
        }),
        this.prisma.dismissedSuggestion.findMany({
          where: {
            profileId,
            OR: [{ until: null }, { until: { gt: now } }],
          },
          select: { key: true },
        }),
        // Rules turned down before v1.36
        this.prisma.ruleSuggestion.findMany({
          where: { profileId, status: 'REJECTED' },
          select: { conditionsJson: true, categoryId: true },
        }),
        this.payees.book(profileId),
      ]);

    const entries = transactions.map(
      ({
        splits,
        suggestedByRuleId,
        dividedByRuleId,
        exceptional,
        loanId,
        cashKey,
        ...t
      }) => ({
        ...t,
        exceptional: exceptional || splits.some((s) => s.exceptional),
        booked: !!(loanId || cashKey),
        amount: t.amount.toNumber(),
        iban: t.counterpartyIban,
        mcc: t.merchantCategoryCode,
        ruleId: suggestedByRuleId,
        split: splits.length > 0,
        parts: splits.map(({ exceptional: _exceptional, ...s }) => ({
          ...s,
          amount: s.amount.toNumber(),
        })),
        dividedBy: dividedByRuleId,
      }),
    );
    const no = new Set(dismissed.map((d) => d.key));
    for (const d of declined) {
      no.add(newRuleKey(d.conditionsJson, d.categoryId));
    }
    return { entries, rules, categories, no, book };
  }

  async getAll(profileId: string, now = new Date()): Promise<Suggestions> {
    const [
      { entries, rules, categories, no, book },
      investments,
      allLoans,
      division,
      goals,
      allAssets,
      cashTaken,
      bills,
    ] = await inTurn([
      () => this.load(profileId, now),
      () => this.investmentPayments(profileId, now),
      () => this.loanPayments(profileId, now),
      () => this.newSavings(profileId, now),
      () => this.goals(profileId, now),
      () => this.costsOfAssets(profileId, now),
      () => this.cash.noWallet(profileId, now),
      () => this.recurring.paymentsOf(profileId, HISTORY_MONTHS + 1, now),
    ]);
    const divide = await this.toDivide(profileId);
    // What was paid first: it decides what there is to divide
    const savings = [
      ...goals.paid,
      ...division,
      ...goals.new.filter((s) => !no.has(s.key)),
    ];
    const loans = allLoans.filter((s) => !no.has(s.key));
    const assets = allAssets.filter((s) => !no.has(s.key));
    const cash: Suggestions['cash'] =
      cashTaken && !no.has(CASH_KEY)
        ? [{ ...cashTaken, kind: 'cash-wallet', key: CASH_KEY }]
        : [];
    // Probably a loan's or an investment's, so not something exceptional
    const asPayment = new Set([
      ...investments.map((s) => s.transaction.id),
      ...allLoans.flatMap((s) =>
        s.kind === 'loan-payments'
          ? s.transactions.map((t) => t.id)
          : [s.repayment.id],
      ),
    ]);
    // Not something to file under a category as well
    const elsewhere = new Set([
      ...investments.map((s) => s.transaction.id),
      ...divide.flatMap((s) => s.transactions.map((t) => t.id)),
    ]);
    const { changes, suggestions: ruleSuggestions } = this.forRules(
      { entries, rules, no, book },
      now,
    );
    const doubted = new Set(
      changes
        .filter(
          (c) => c.kind === 'rule-category' || c.kind === 'rule-corrected',
        )
        .map((c) => c.ruleId),
    );
    const { groups, unknown } = this.categorise(
      entries.filter((e) => e.categoryId || !elsewhere.has(e.id)),
      rules.filter((r) => !doubted.has(r.id)),
      no,
      book,
    );
    const names = await this.payees.suggestions(profileId, (key) =>
      no.has(key),
    );

    const current = monthOf(now);
    const budgetFacts = await this.budgets.getFacts(
      profileId,
      addMonths(current, -HISTORY_MONTHS),
      addMonths(current, -1),
    );
    const budgets = suggestBudgets(
      budgetFacts,
      current,
      this.firstCompleteMonth(entries),
    )
      .map((s) => ({
        ...s,
        typical: round2(s.typical),
        key: budgetKey(s),
      }))
      .filter((s) => !no.has(s.key));

    const typeOf = new Map(categories.map((c) => [c.id, c.type]));
    const descriptions = new Map(entries.map((e) => [e.id, e.description]));
    const exceptional = suggestExceptional(
      entries.map((e) => {
        const { id, key } = book.shown(sourceOf(e));
        return {
          id: e.id,
          date: e.date,
          amount: e.amount,
          payee: id ?? (key || payeeOf(e.description)),
          categoryId: e.categoryId,
          type: (e.categoryId && typeOf.get(e.categoryId)) || null,
          exceptional: e.exceptional,
          settled:
            e.booked || e.split || bills.has(e.id) || asPayment.has(e.id),
        };
      }),
      current,
      this.firstCompleteMonth(entries),
      (id) => no.has(EXCEPTIONAL_KEY + id),
    ).map(({ transaction, ...s }) => ({
      ...s,
      key: EXCEPTIONAL_KEY + transaction.id,
      transaction: {
        ...transaction,
        description: descriptions.get(transaction.id)!,
      },
    }));

    const yearAgo = monthsBefore(now, 12);
    const uses = await this.countUses(profileId, yearAgo);
    const categoryFacts: CategoryFacts[] = categories.map((c) => ({
      id: c.id,
      name: c.name,
      type: c.type,
      parentId: c.parentId,
      ...(uses.get(c.id) ?? { uses: 0, usesLastYear: 0, firstUse: null }),
      settled:
        c.budget !== null ||
        c._count.children > 0 ||
        c._count.savingsGoals > 0 ||
        c._count.cashWallets > 0,
    }));
    const categorySuggestions = suggestCategories(
      entries.filter((e) => e.date >= yearAgo),
      unknown.filter((e) => e.date >= yearAgo),
      categoryFacts,
      now,
    )
      .map((s) => ({
        ...s,
        amount: round2(s.amount),
        key: categoryKey(s),
      }))
      .filter((s) => !no.has(s.key));

    return {
      savings,
      categorise: groups,
      divide,
      rules: ruleSuggestions,
      budgets,
      exceptional,
      categories: categorySuggestions,
      names,
      investments,
      loans,
      assets,
      cash,
      total:
        savings.length +
        groups.length +
        divide.length +
        ruleSuggestions.length +
        budgets.length +
        exceptional.length +
        categorySuggestions.length +
        names.length +
        investments.length +
        loans.length +
        assets.length +
        cash.length,
    };
  }

  /** Rules to add, change or divide with. */
  private forRules(
    {
      entries,
      rules,
      no,
      book,
    }: Pick<
      Awaited<ReturnType<SuggestionsService['load']>>,
      'entries' | 'rules' | 'no' | 'book'
    >,
    now: Date,
  ) {
    const facts: RuleFacts[] = rules.map((r) => ({
      ...r,
      divides: r.parts.length > 0,
    }));
    const dividing: DividingFacts[] = rules
      .filter((r) => r.parts.length)
      .map((r) => ({ ...r, parts: factsOf(r.parts) }));
    const byId = new Map(
      rules.map((r) => [r.id, { name: r.name, categoryId: r.categoryId }]),
    );
    const changes = reviewRules(entries, facts, now);
    const divisions = suggestDivisions(entries, dividing, this.matches, (s) =>
      no.has(ruleKey(s)),
    );
    const divided = [...dividing.filter((r) => r.enabled), ...divisions];
    // A name with a category does what a rule for it would, and what is
    // divided is not to go into one category as a whole
    const open = entries.filter(
      (e) =>
        (!e.categoryId ||
          book.categoryFor(sourceOf(e), e.amount) !== e.categoryId) &&
        !divided.some((r) => this.matches(r.conditionsJson, e)),
    );

    const suggestions: Suggestions['rules'] = [
      ...changes,
      ...suggestNewRules(open, facts, this.matches, (s) => no.has(ruleKey(s))),
      ...reviewDivisions(entries, dividing, this.matches),
      ...divisions,
    ]
      .map((s) => ({
        ...s,
        key: ruleKey(s),
        rule: 'ruleId' in s ? (byId.get(s.ruleId) ?? null) : null,
      }))
      .filter((s) => !no.has(s.key));
    return { changes, suggestions };
  }

  /** Those of the usual size are one decision per rule, each other one is
   * its own. */
  private async toDivide(profileId: string): Promise<Suggestions['divide']> {
    const waiting = await this.divisions.waiting(profileId);
    return waiting.flatMap(({ rule, typical, transactions, newest }) => {
      const plain = ({ usual: _usual, ...t }: Divided) => t;
      const usual = transactions.filter((t) => t.usual && t.splits);
      const unusual = transactions.filter((t) => !t.usual || !t.splits);
      return [
        ...(usual.length
          ? [
              {
                key: `${LEFT_WHOLE_UP_TO}${rule.id}|${newest.toISOString()}`,
                kind: 'divide' as const,
                rule,
                unusual: false,
                typical,
                transactions: usual.map(plain),
              },
            ]
          : []),
        ...unusual.map((t) => ({
          key: LEFT_WHOLE + t.id,
          kind: 'divide' as const,
          rule,
          unusual: true,
          typical,
          transactions: [plain(t)],
        })),
      ];
    });
  }

  private async newSavings(
    profileId: string,
    now: Date,
  ): Promise<Suggestions['savings']> {
    const { division, unassigned } = await this.savingsPot.get(profileId, now);
    return division
      ? [{ ...division, kind: 'savings-division', amount: unassigned }]
      : [];
  }

  /**
   * One per home or car, and only until something was said about it: later on
   * its own screen marks what else is likely.
   */
  private async costsOfAssets(
    profileId: string,
    now: Date,
  ): Promise<Suggestions['assets']> {
    const { assets, categories, bills } = await this.assetCosts.overview(
      profileId,
      now,
    );
    return assets.flatMap(({ id, name, kind, chosen, soldOn, likely }) => {
      const wanted = new Set([...likely.categoryIds, ...likely.recurringIds]);
      if (chosen || soldOn || !wanted.size) return [];
      return [
        {
          key: `${ASSET_COSTS_KEY}${id}`,
          kind: 'asset-costs' as const,
          assetId: id,
          asset: name,
          assetKind: kind,
          names: [...categories, ...bills]
            .filter((c) => wanted.has(c.id))
            .map((c) => c.name),
          costs: likely,
        },
      ];
    });
  }

  private async goals(profileId: string, now: Date) {
    const { active, suggested } = await this.goalPayments.overview(
      profileId,
      now,
    );
    return {
      paid: active.flatMap(({ id, name, savedAmount, follows, payment }) => {
        if (!follows || !payment) return [];
        const { key, ...paid } = payment;
        return [
          {
            key,
            kind: 'goal-paid' as const,
            for: follows.kind,
            goalId: id,
            goal: name,
            savedAmount: savedAmount.toNumber(),
            payment: paid,
          },
        ];
      }),
      new: suggested.map(({ kind, id, name, amount, due }) => ({
        key: goalKey(kind, id),
        kind: 'goal-new' as const,
        for: { kind, id, name, amount, due },
      })),
    };
  }

  /**
   * One suggestion per payment, under the key that `InvestmentsService` keeps
   * for a payment that was turned down.
   */
  private async investmentPayments(
    profileId: string,
    now: Date,
  ): Promise<Suggestions['investments']> {
    const seen = new Set<string>();
    return (await this.investments.findAll(profileId, now)).flatMap((i) =>
      i.likely
        .filter((p) => !seen.has(p.id) && seen.add(p.id))
        .map(({ id, day, amount, description }) => ({
          key: dismissedPaymentKey(i.id, id),
          kind: 'investment-payment' as const,
          investmentId: i.id,
          investment: i.name,
          transaction: { id, date: day, amount, description },
        })),
    );
  }

  /**
   * One suggestion per loan, however many payments: years of them are one
   * decision. The newest one is in its key, so turning it down lasts until
   * another payment arrives. And one per early repayment to ask about.
   */
  private async loanPayments(
    profileId: string,
    now: Date,
  ): Promise<Suggestions['loans']> {
    return (await this.loans.findAll(profileId, now)).flatMap((loan) => [
      ...loan.questions.map((repayment) => ({
        key: `${REPAYMENT_KEY}${loan.id}|${repayment.id}`,
        kind: 'loan-repayment' as const,
        loanId: loan.id,
        loan: loan.name,
        repayment,
      })),
      ...(loan.likely.length
        ? [
            {
              key: `loan-payments|${loan.id}|${loan.likely[0].id}`,
              kind: 'loan-payments' as const,
              loanId: loan.id,
              loan: loan.name,
              transactions: loan.likely.map(
                ({ id, day, amount, description }) => ({
                  id,
                  date: day,
                  amount,
                  description,
                }),
              ),
            },
          ]
        : []),
    ]);
  }

  /** Transactions without a category, one group per payee and category. */
  private categorise(
    entries: Loaded[],
    rules: CategorizationRule[],
    no: Set<string>,
    book: PayeeBook,
  ) {
    const history = new History(entries);
    const byRule = new Map(rules.map((r) => [r.id, r]));
    const groups = new Map<string, CategoriseSuggestion>();
    const unknown: Loaded[] = [];

    const open = entries
      .filter((e) => !e.categoryId && !e.split)
      .sort((a, b) => b.date.getTime() - a.date.getTime());
    for (const e of open) {
      const payee = payeeOf(e.description);
      const rule = e.ruleId ? byRule.get(e.ruleId) : undefined;
      const options: (Prediction | null)[] = [
        rule?.categoryId
          ? {
              categoryId: rule.categoryId,
              because: { kind: 'rule', text: rule.name, agree: 0, total: 0 },
            }
          : null,
        this.byName(book, e),
        history.predict(e),
      ];
      const pick = options.find(
        (o) => o && !no.has(categoriseKey(payee, o.categoryId)),
      );
      if (!pick) {
        unknown.push(e);
        continue;
      }
      const key = categoriseKey(payee, pick.categoryId);
      const group: CategoriseSuggestion = groups.get(key) ?? {
        key,
        kind: 'categorise',
        payee:
          this.nameOf(book, e) ?? payeeLabel(e.description, history.filler),
        ...pick,
        transactions: [],
      };
      group.transactions.push({
        id: e.id,
        date: isoDay(e.date),
        amount: e.amount,
        description: e.description,
      });
      groups.set(key, group);
    }
    return {
      groups: [...groups.values()].sort(
        (a, b) => b.transactions.length - a.transactions.length,
      ),
      unknown,
    };
  }

  /** The category that comes with the name the user gave. */
  private byName(book: PayeeBook, e: Loaded): Prediction | null {
    const source = sourceOf(e);
    const categoryId = book.categoryFor(source, e.amount);
    if (!categoryId) return null;
    const text = book.shown(source).name;
    return { categoryId, because: { kind: 'named', text, agree: 0, total: 0 } };
  }

  /** What the screens call it; null when they show the bank's text. */
  private nameOf(book: PayeeBook, row: SourceRow): string | null {
    const { id, name } = book.shown(sourceOf(row));
    return id || book.tidy ? name : null;
  }

  /** The month the transactions start in counts only if it starts with it. */
  private firstCompleteMonth(entries: Entry[]) {
    let first: Date | null = null;
    for (const { date } of entries) if (!first || date < first) first = date;
    if (!first) return '9999-12';
    return first.getUTCDate() <= 5
      ? monthOf(first)
      : addMonths(monthOf(first), 1);
  }

  private async countUses(profileId: string, yearAgo: Date) {
    const uses = new Map<
      string,
      { uses: number; usesLastYear: number; firstUse: Date | null }
    >();
    const add = (
      id: string | null,
      count: number,
      last: number,
      date: Date,
    ) => {
      if (!id) return;
      const u = uses.get(id) ?? { uses: 0, usesLastYear: 0, firstUse: null };
      u.uses += count;
      u.usesLastYear += last;
      if (!u.firstUse || date < u.firstUse) u.firstUse = date;
      uses.set(id, u);
    };
    const [ever, lastYear, splits] = await Promise.all([
      this.prisma.transaction.groupBy({
        by: ['categoryId'],
        where: { profileId, categoryId: { not: null } },
        _count: { _all: true },
        _min: { date: true },
      }),
      this.prisma.transaction.groupBy({
        by: ['categoryId'],
        where: {
          profileId,
          categoryId: { not: null },
          date: { gte: yearAgo },
        },
        _count: { _all: true },
      }),
      this.prisma.transactionSplit.findMany({
        where: { parent: { profileId }, categoryId: { not: null } },
        select: { categoryId: true, parent: { select: { date: true } } },
      }),
    ]);
    const recent = new Map(lastYear.map((g) => [g.categoryId, g._count._all]));
    for (const g of ever) {
      add(
        g.categoryId,
        g._count._all,
        recent.get(g.categoryId) ?? 0,
        g._min.date!,
      );
    }
    for (const s of splits) {
      const { date } = s.parent;
      add(s.categoryId, 1, date >= yearAgo ? 1 : 0, date);
    }
    return uses;
  }

  /** How many rule suggestions wait, for Home Assistant. */
  async countRules(profileId: string, now = new Date()): Promise<number> {
    const known = await this.load(profileId, now);
    return this.forRules(known, now).suggestions.length;
  }

  /** The category for a transaction being typed in: a rule's, or the usual. */
  async forDescription(
    { description, amount = -1 }: { description: string; amount?: number },
    profileId: string,
    now = new Date(),
  ): Promise<Prediction | { categoryId: null; because: null }> {
    const { entries, rules, book } = await this.load(profileId, now);
    const entry: Loaded = {
      id: '',
      date: now,
      amount,
      description,
      iban: null,
      mcc: null,
      categoryId: null,
      ruleId: null,
      split: false,
      parts: [],
      dividedBy: null,
      createdAt: now,
      exceptional: false,
      booked: false,
    };
    const rule = rules
      .filter((r) => r.enabled && !r.parts.length)
      .sort((a, b) => b.priority - a.priority)
      .find((r) => this.matches(r.conditionsJson, entry));
    if (rule?.categoryId) {
      return {
        categoryId: rule.categoryId,
        because: { kind: 'rule', text: rule.name, agree: 0, total: 0 },
      };
    }
    return (
      this.byName(book, entry) ??
      new History(entries).predict(entry) ?? { categoryId: null, because: null }
    );
  }

  /**
   * The transactions without a category from the same payee as one that has
   * one. Someone who has just filed a new shop has not chosen often enough for
   * a suggestion yet, but usually means all of them.
   */
  async similar(transactionId: string, profileId: string) {
    const one = await this.prisma.transaction.findFirst({
      where: { id: transactionId, profileId },
      select: { ...SOURCE_SELECT, amount: true, categoryId: true },
    });
    if (!one) throw new NotFoundException('Transaction not found');
    const payee = payeeOf(one.description);
    const { categoryId } = one;
    if (!categoryId || !payee) return { payee, categoryId, transactionIds: [] };

    const book = await this.payees.book(profileId);
    const called = (row: SourceRow) => {
      const { id, key } = book.shown(sourceOf(row));
      return id ?? (key && `key:${key}`);
    };
    const name = called(one);

    const out = one.amount.toNumber() < 0;
    const open = await this.prisma.transaction.findMany({
      where: {
        profileId,
        categoryId: null,
        isTransfer: false,
        cashKey: null,
        splits: { none: {} },
        amount: out ? { lt: 0 } : { gte: 0 },
      },
      select: { ...SOURCE_SELECT, id: true },
    });
    return {
      payee: this.nameOf(book, one) ?? payeeName(one.description),
      categoryId,
      transactionIds: open
        .filter(
          (t) =>
            payeeOf(t.description) === payee || (name && called(t) === name),
        )
        .map((t) => t.id),
    };
  }

  /** Gives them that category; the answer is what `undoCategories` takes. */
  async applyToSimilar(
    transactionId: string,
    profileId: string,
  ): Promise<CategorisedDto> {
    const { categoryId, transactionIds } = await this.similar(
      transactionId,
      profileId,
    );
    if (!categoryId) throw new BadRequestException('It has no category');
    await this.categoriseAll(transactionIds, categoryId, profileId);
    return { categoryId, transactionIds };
  }

  private async categoriseAll(
    ids: string[],
    categoryId: string,
    profileId: string,
  ) {
    for (const part of chunks(ids)) {
      await this.prisma.transaction.updateMany({
        where: { id: { in: part }, profileId, categoryId: null },
        data: { categoryId },
      });
    }
  }

  // ---- Answers ----

  async dismiss(key: string, profileId: string, undo = false) {
    // The loan has to know: such a payment is spending then
    if (key.startsWith(REPAYMENT_KEY)) {
      const [loanId, id] = key.slice(REPAYMENT_KEY.length).split('|');
      await this.loans.answer(loanId, id, undo ? null : 'NO', profileId);
      return { dismissed: !undo };
    }
    if (undo) {
      await this.prisma.dismissedSuggestion.deleteMany({
        where: { profileId, key },
      });
      return { dismissed: false };
    }
    const until = key.startsWith('budget-')
      ? monthsBefore(new Date(), -BUDGET_SNOOZE_MONTHS)
      : key.startsWith(DIVISION_KEY)
        ? daysFrom(new Date(), SAVINGS_SNOOZE_DAYS)
        : null;
    await this.prisma.dismissedSuggestion.upsert({
      where: { profileId_key: { profileId, key } },
      create: { profileId, key, until },
      update: { until },
    });
    return { dismissed: true };
  }

  /**
   * Accepts suggestions by key. They are worked out again first, so what is
   * applied is what holds now, never what an old page still shows.
   */
  async accept(items: AcceptItemDto[], profileId: string) {
    const all = await this.getAll(profileId);
    const byKey = new Map(
      [
        ...all.savings,
        ...all.categorise,
        ...all.divide,
        ...all.rules,
        ...all.budgets,
        ...all.exceptional,
        ...all.categories,
        ...all.names,
        ...all.investments,
        ...all.loans,
        ...all.assets,
      ].map((s) => [s.key, s]),
    );
    const chosen = items.map((item) => ({ item, s: byKey.get(item.key) }));
    if (chosen.some(({ s }) => !s)) {
      throw new NotFoundException('This suggestion no longer applies');
    }
    if (
      chosen.some(
        ({ item, s }) => s!.kind === 'loan-repayment' && !item.repayment,
      )
    ) {
      throw new BadRequestException('Say what the early repayment changed');
    }

    const categorised: CategorisedDto[] = [];
    const divided: string[] = [];
    const newRules: string[] = [];
    const exceptional: string[] = [];
    for (const { item, s } of chosen) {
      switch (s!.kind) {
        case 'categorise':
          categorised.push(await this.acceptCategory(s!, item, profileId));
          break;
        case 'divide': {
          const only = item.transactionIds && new Set(item.transactionIds);
          const ids = s!.transactions
            .map((t) => t.id)
            .filter((id) => !only || only.has(id));
          const done = await this.divisions.divide(s!.rule.id, ids, profileId);
          divided.push(...done.transactionIds);
          break;
        }
        case 'rule-divide':
          newRules.push(await this.addDividing(s!, item, profileId));
          break;
        case 'rule-parts':
          await this.rules.update(s!.ruleId, profileId, { parts: s!.parts });
          break;
        case 'rule-new':
        case 'rule-automatic':
        case 'rule-category':
        case 'rule-corrected':
        case 'rule-unused':
          await this.acceptRule(s!, item, profileId);
          break;
        case 'budget-new':
        case 'budget-raise':
        case 'budget-lower':
        case 'budget-yearly':
          await this.acceptBudget(s!, item, profileId);
          break;
        case 'exceptional': {
          // Whole ones only: divided since, it is no longer suggested
          const { id } = s!.transaction;
          await this.prisma.transaction.updateMany({
            where: { id, profileId },
            data: { exceptional: true },
          });
          exceptional.push(id);
          break;
        }
        case 'category-merge':
          await this.merge(s!, profileId);
          break;
        case 'category-new':
        case 'category-split':
          await this.createCategory(s!, item, profileId);
          break;
        case 'payee-new': {
          const { name, words, ibans } = s!;
          await this.payees.create(
            { name: item.name?.trim() || name, words, ibans },
            profileId,
          );
          break;
        }
        case 'savings-division':
          await this.savingsPot.assign(
            s!.shares.filter((share) => share.amount > 0),
            profileId,
          );
          break;
        case 'goal-new':
          await this.goalPayments.follow(
            s!.for.kind === 'loan'
              ? { loanId: s!.for.id }
              : { recurringId: s!.for.id },
            profileId,
          );
          break;
        case 'goal-paid':
          await this.goalPayments.markPaid(
            s!.goalId,
            { paymentId: s!.payment.id, fromSavings: item.fromSavings },
            profileId,
          );
          break;
        case 'loan-payments': {
          const only = item.transactionIds && new Set(item.transactionIds);
          const ids = s!.transactions
            .map((t) => t.id)
            .filter((id) => !only || only.has(id));
          if (ids.length) {
            await this.loans.addPayments(s!.loanId, ids, profileId);
          }
          break;
        }
        case 'loan-repayment':
          await this.loans.answer(
            s!.loanId,
            s!.repayment.id,
            item.repayment!,
            profileId,
          );
          break;
        case 'asset-costs':
          await this.assetCosts.setCosts(s!.assetId, s!.costs, profileId);
          break;
        case 'investment-payment':
          await this.investments.addPayments(
            s!.investmentId,
            [s!.transaction.id],
            profileId,
          );
          break;
      }
    }
    return {
      accepted: items.length,
      categorised,
      divided,
      rules: newRules,
      exceptional,
    };
  }

  private async acceptCategory(
    s: CategoriseSuggestion,
    item: AcceptItemDto,
    profileId: string,
  ): Promise<CategorisedDto> {
    const only = item.transactionIds && new Set(item.transactionIds);
    const ids = s.transactions
      .map((t) => t.id)
      .filter((id) => !only || only.has(id));
    await this.categoriseAll(ids, s.categoryId, profileId);
    return { categoryId: s.categoryId, transactionIds: ids };
  }

  async undoCategories(categorised: CategorisedDto[], profileId: string) {
    let count = 0;
    for (const { categoryId, transactionIds } of categorised) {
      for (const part of chunks(transactionIds)) {
        const result = await this.prisma.transaction.updateMany({
          where: { id: { in: part }, profileId, categoryId },
          data: { categoryId: null },
        });
        count += result.count;
      }
    }
    return { count };
  }

  private async acceptRule(
    s: NewRule | RuleChange,
    item: AcceptItemDto,
    profileId: string,
  ) {
    if (s.kind === 'rule-new') {
      const category = await this.prisma.category.findFirst({
        where: { id: s.categoryId, profileId },
        select: { name: true },
      });
      const text = s.field === 'mcc' ? `MCC ${s.text}` : s.text;
      await this.rules.create(
        {
          name: item.name ?? `${text} → ${category?.name ?? ''}`,
          conditionsJson: s.conditionsJson,
          categoryId: s.categoryId,
          mode: RuleMode.AUTO_APPLY,
        },
        profileId,
      );
      return;
    }
    await this.rules.update(
      s.ruleId,
      profileId,
      s.kind === 'rule-automatic'
        ? { mode: RuleMode.AUTO_APPLY }
        : s.kind === 'rule-category'
          ? { categoryId: s.categoryId }
          : { enabled: false },
    );
  }

  private async addDividing(
    s: NewDivision,
    item: AcceptItemDto,
    profileId: string,
  ): Promise<string> {
    const { id } = await this.rules.create(
      {
        name: item.name?.trim() || s.text,
        conditionsJson: s.conditionsJson,
        mode: RuleMode.AUTO_APPLY,
        parts: s.parts,
      },
      profileId,
    );
    return id;
  }

  private async acceptBudget(
    s: BudgetSuggestion,
    item: AcceptItemDto,
    profileId: string,
  ) {
    const month = monthOf(new Date());
    const { budgetRollover } = await this.budgets.getBudget(
      s.categoryId,
      month,
      profileId,
    );
    await this.budgets.setBudget(
      s.categoryId,
      {
        amount: s.amount,
        period: s.period,
        rollover: s.period === 'MONTHLY' && budgetRollover,
        month: item.from === 'next' ? addMonths(month, 1) : month,
      },
      profileId,
    );
  }

  private async createCategory(
    s: CategorySuggestion,
    item: AcceptItemDto,
    profileId: string,
  ) {
    const name = (item.name ?? s.name ?? '').trim();
    if (!name) throw new BadRequestException('The new category needs a name');
    const [from, rules] = await Promise.all([
      s.fromId
        ? this.prisma.category.findFirst({ where: { id: s.fromId, profileId } })
        : null,
      s.fromId
        ? this.prisma.categorizationRule.findMany({
            where: { profileId, categoryId: s.fromId },
          })
        : ([] as CategorizationRule[]),
    ]);
    // Rules and names that only ever pick these transactions follow them.
    const moving = new Set(s.transactionIds);
    const { entries, book } = await this.load(profileId, new Date());
    const inCategory = s.fromId
      ? entries.filter((e) => e.categoryId === s.fromId)
      : [];
    const moves = (rows: Loaded[]) => {
      const inside = rows.filter((e) => moving.has(e.id)).length;
      return inside > 0 && inside >= rows.length * 0.9;
    };
    const following = rules.filter((rule) =>
      moves(inCategory.filter((e) => this.matches(rule.conditionsJson, e))),
    );
    const names = book.payees.filter(
      (p) =>
        s.fromId &&
        p.category?.id === s.fromId &&
        moves(inCategory.filter((e) => book.named(sourceOf(e))?.id === p.id)),
    );

    await this.prisma.$transaction(async (tx) => {
      const { id } = await tx.category.create({
        data: {
          profileId,
          name,
          icon: item.icon?.trim() || from?.icon || '🏷️',
          color: from?.color ?? null,
          type: 'EXPENSE',
          parentId: s.intoId,
          // The same spending as before, so as essential as it was, and a
          // cost of the same home or car
          isEssential: from?.isEssential ?? false,
          assetId: from?.assetId ?? null,
          isFuel: from?.isFuel ?? false,
        },
      });
      for (const part of chunks(s.transactionIds)) {
        await tx.transaction.updateMany({
          where: { id: { in: part }, profileId, categoryId: s.fromId },
          data: { categoryId: id },
        });
      }
      await tx.categorizationRule.updateMany({
        where: { profileId, id: { in: following.map((r) => r.id) } },
        data: { categoryId: id, changedAt: new Date() },
      });
      await tx.payee.updateMany({
        where: { profileId, id: { in: names.map((p) => p.id) } },
        data: { categoryId: id },
      });
    });
  }

  /** Everything in a subcategory goes to its group, and it is deleted. */
  private async merge(s: CategorySuggestion, profileId: string) {
    const [fromId, intoId] = [s.fromId!, s.intoId!];
    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const move = {
        where: { categoryId: fromId },
        data: { categoryId: intoId },
      };
      await tx.transaction.updateMany(move);
      await tx.transactionSplit.updateMany(move);
      await tx.categorizationRule.updateMany(move);
      await tx.rulePart.updateMany(move);
      await tx.payee.updateMany(move);
      await tx.category.deleteMany({ where: { id: fromId, profileId } });
    });
  }
}
