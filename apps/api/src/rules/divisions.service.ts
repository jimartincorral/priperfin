import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  RuleMode,
  type CategorizationRule,
  type Transaction,
} from '../generated/client';
import { PrismaService } from '../prisma/prisma.service';
import { fillerWords, payeeOf } from '../suggestions/history';
import { phrasesOf } from '../suggestions/phrases';
import {
  divide,
  refit,
  usualFor,
  type RulePartFacts,
  type SplitFacts,
  type Usual,
} from './division';
import { RuleEvaluatorService } from './rule-evaluator.service';

/** What a rule's conditions are held against, two years back. */
const HISTORY_MONTHS = 24;
/** Prisma turns `in` lists into query parameters, and SQLite limits those. */
const CHUNK = 500;

export const PARTS = {
  parts: {
    orderBy: { position: 'asc' },
    include: {
      category: { select: { id: true, name: true, icon: true } },
      costObject: { select: { id: true, name: true, icon: true } },
    },
  },
} satisfies Prisma.CategorizationRuleInclude;
export type DividingRule = CategorizationRule & {
  parts: Prisma.RulePartGetPayload<object>[];
};

/** Payments a rule may divide: whole, and not booked anywhere else. */
const WHOLE = {
  isTransfer: false,
  loanId: null,
  investmentId: null,
  cashKey: null,
  splits: { none: {} },
} satisfies Prisma.TransactionWhereInput;

const PAYMENT_SELECT = {
  id: true,
  date: true,
  amount: true,
  description: true,
  notes: true,
  merchant: true,
  merchantCategoryCode: true,
  createdAt: true,
  account: { select: { name: true } },
} satisfies Prisma.TransactionSelect;
type PaymentRow = Prisma.TransactionGetPayload<{
  select: typeof PAYMENT_SELECT;
}>;

/** A payment, with what a rule would make of it. */
export interface Divided {
  id: string;
  date: string;
  amount: number;
  description: string;
  /** Null when the fixed amounts leave nothing for the rest. */
  splits: SplitFacts[] | null;
  /** Of a size this rule is known for. */
  usual: boolean;
}

/** Payments of one rule that wait for the user's word. */
export interface Waiting {
  rule: { id: string; name: string };
  /** What such a payment usually is, signed. */
  typical: number | null;
  transactions: Divided[];
  /** When the last of them came in. */
  newest: Date;
}

export const LEFT_WHOLE = 'divide|';
/** Then the rule, and when the last payment it was about came in. */
export const LEFT_WHOLE_UP_TO = 'divide-all|';

export const factsOf = (parts: DividingRule['parts']): RulePartFacts[] =>
  parts.map((p) => ({
    kind: p.kind,
    value: p.value?.toNumber() ?? null,
    categoryId: p.categoryId,
    costObjectId: p.costObjectId,
    description: p.description,
  }));

const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const chunks = <T>(list: T[]): T[][] =>
  Array.from({ length: Math.ceil(list.length / CHUNK) }, (_, i) =>
    list.slice(i * CHUNK, (i + 1) * CHUNK),
  );

/**
 * Rules that divide a payment over several categories, the same way each
 * time. The only one that writes `dividedByRuleId`. A payment of an unusual
 * size is never divided without asking, and neither are those that were there
 * before the rule.
 */
@Injectable()
export class DivisionsService {
  constructor(
    private prisma: PrismaService,
    private evaluator: RuleEvaluatorService,
  ) {}

  private rules(profileId: string): Promise<DividingRule[]> {
    return this.prisma.categorizationRule.findMany({
      where: { profileId, enabled: true, parts: { some: {} } },
      orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }],
      include: { parts: { orderBy: { position: 'asc' } } },
    });
  }

  private fits(rule: CategorizationRule, row: PaymentRow) {
    return this.evaluator.matches(row as unknown as Transaction, rule);
  }

  /** What is usual for each of these rules, a payment itself left out. */
  private async usual(profileId: string) {
    const now = new Date();
    const rows = await this.prisma.transaction.findMany({
      where: {
        profileId,
        isTransfer: false,
        cashKey: null,
        date: {
          gte: new Date(
            Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - HISTORY_MONTHS),
          ),
        },
      },
      orderBy: { date: 'desc' },
      select: { ...PAYMENT_SELECT, _count: { select: { splits: true } } },
    });
    const known = new Map<string, typeof rows>();
    return (rule: DividingRule, id: string): Usual => {
      let fitted = known.get(rule.id);
      if (!fitted) {
        fitted = rows.filter((r) => this.fits(rule, r));
        known.set(rule.id, fitted);
      }
      const others = fitted.filter((r) => r.id !== id);
      const amounts = (list: typeof rows) =>
        list.map((r) => r.amount.toNumber());
      return usualFor(
        rule.parts,
        amounts(others),
        amounts(others.filter((r) => r._count.splits > 0)),
      );
    };
  }

  private divided(rule: DividingRule, row: PaymentRow, usual: Usual): Divided {
    const amount = row.amount.toNumber();
    return {
      id: row.id,
      date: isoDay(row.date),
      amount,
      description: row.description,
      splits: divide(factsOf(rule.parts), amount),
      usual: usual.has(amount),
    };
  }

  /**
   * Divides what just came in as the user's rules say. To be called once
   * loans, investments and wallets took what is theirs.
   */
  async follow(profileId: string, arrived: Prisma.TransactionWhereInput) {
    const rules = await this.rules(profileId);
    if (!rules.length) return 0;
    const rows = await this.prisma.transaction.findMany({
      where: { AND: [{ profileId, ...WHOLE }, arrived] },
      select: PAYMENT_SELECT,
    });
    const found = rows.flatMap((row) => {
      const rule = rules.find((r) => this.fits(r, row));
      return rule ? [{ rule, row }] : [];
    });
    if (!found.length) return 0;
    const usual = await this.usual(profileId);
    let count = 0;
    for (const rule of new Set(found.map((f) => f.rule))) {
      const own = found.filter((f) => f.rule === rule);
      await this.prisma.categorizationRule.update({
        where: { id: rule.id },
        data: {
          matchCount: { increment: own.length },
          lastMatched: new Date(),
        },
      });
      if (rule.mode !== RuleMode.AUTO_APPLY) continue;
      const list = own
        .map(({ row }) => this.divided(rule, row, usual(rule, row.id)))
        .filter((d) => d.usual);
      count += (await this.write(rule.id, list)).length;
    }
    return count;
  }

  /** Those that can be divided; the answer is which they were. */
  private async write(ruleId: string, list: Divided[]): Promise<string[]> {
    const able = list.filter((d) => d.splits);
    for (const part of chunks(able)) {
      await this.prisma.$transaction([
        this.prisma.transactionSplit.createMany({
          data: part.flatMap((d) =>
            d.splits!.map((s) => ({ ...s, parentId: d.id })),
          ),
        }),
        // What was exceptional as a whole is so in its parts
        this.prisma.transactionSplit.updateMany({
          where: {
            parent: { id: { in: part.map((d) => d.id) }, exceptional: true },
          },
          data: { exceptional: true },
        }),
        this.prisma.transaction.updateMany({
          where: { id: { in: part.map((d) => d.id) } },
          data: { dividedByRuleId: ruleId, exceptional: false },
        }),
      ]);
    }
    return able.map((d) => d.id);
  }

  private async rule(id: string, profileId: string): Promise<DividingRule> {
    const rule = await this.prisma.categorizationRule.findFirst({
      where: { id, profileId },
      include: { parts: { orderBy: { position: 'asc' } } },
    });
    if (!rule) throw new NotFoundException('Rule not found or access denied');
    if (!rule.parts.length) {
      throw new BadRequestException('This rule does not divide payments');
    }
    return rule;
  }

  /**
   * The payments that are whole and that this rule fits, newest first, for the
   * user to pick from. `left` are those they said no to before.
   */
  async payments(ruleId: string, profileId: string) {
    const rule = await this.rule(ruleId, profileId);
    const [rows, usual, no] = await Promise.all([
      this.prisma.transaction.findMany({
        where: { profileId, ...WHOLE },
        orderBy: { date: 'desc' },
        select: PAYMENT_SELECT,
      }),
      this.usual(profileId),
      this.leftWhole(profileId),
    ]);
    return {
      rule: { id: rule.id, name: rule.name },
      transactions: rows
        .filter((row) => this.fits(rule, row))
        .map((row) => ({
          row,
          d: this.divided(rule, row, usual(rule, row.id)),
        }))
        .filter(({ d }) => d.splits)
        .map(({ row, d }) => ({ ...d, left: no(rule.id, row, d) })),
    };
  }

  /** Divides those the user picked, whatever their size. */
  async divide(ruleId: string, ids: string[], profileId: string) {
    const rule = await this.rule(ruleId, profileId);
    const rows: PaymentRow[] = [];
    for (const part of chunks([...new Set(ids)])) {
      rows.push(
        ...(await this.prisma.transaction.findMany({
          where: { profileId, ...WHOLE, id: { in: part } },
          select: PAYMENT_SELECT,
        })),
      );
    }
    const any: Usual = { amount: null, has: () => true };
    const divided = await this.write(
      rule.id,
      rows
        .filter((row) => this.fits(rule, row))
        .map((row) => this.divided(rule, row, any)),
    );
    return { transactionIds: divided };
  }

  /** Makes them whole again; only those a rule divided. */
  async undo(ids: string[], profileId: string) {
    let count = 0;
    for (const part of chunks([...new Set(ids)])) {
      const theirs = {
        id: { in: part },
        profileId,
        dividedByRuleId: { not: null },
      };
      const [, , { count: some }] = await this.prisma.$transaction([
        this.prisma.transaction.updateMany({
          where: {
            ...theirs,
            splits: { some: {}, every: { exceptional: true } },
          },
          data: { exceptional: true },
        }),
        this.prisma.transactionSplit.deleteMany({ where: { parent: theirs } }),
        this.prisma.transaction.updateMany({
          where: theirs,
          data: { dividedByRuleId: null },
        }),
      ]);
      count += some;
    }
    return { count };
  }

  // ---- What waits for the user ----

  /** Which payments the user wants to leave whole. */
  private async leftWhole(profileId: string) {
    const rows = await this.prisma.dismissedSuggestion.findMany({
      where: {
        profileId,
        OR: [
          { key: { startsWith: LEFT_WHOLE } },
          { key: { startsWith: LEFT_WHOLE_UP_TO } },
        ],
      },
      select: { key: true },
    });
    const single = new Set(rows.map((r) => r.key));
    const upTo = new Map<string, number>();
    for (const { key } of rows) {
      if (!key.startsWith(LEFT_WHOLE_UP_TO)) continue;
      const [ruleId, at] = key.slice(LEFT_WHOLE_UP_TO.length).split('|');
      upTo.set(ruleId, Math.max(upTo.get(ruleId) ?? 0, Date.parse(at) || 0));
    }
    // The answer for all at once was about those of the usual size
    return (ruleId: string, row: PaymentRow, d: Divided) =>
      single.has(LEFT_WHOLE + row.id) ||
      (d.usual &&
        !!d.splits &&
        row.createdAt.getTime() <= (upTo.get(ruleId) ?? 0));
  }

  /** What came in since and was not divided: a rule only suggests it, or it
   * is of an unusual size. */
  async waiting(profileId: string): Promise<Waiting[]> {
    const rules = await this.rules(profileId);
    const since = rules
      .map((r) => r.dividesSince)
      .filter((d): d is Date => !!d)
      .sort((a, b) => a.getTime() - b.getTime())[0];
    if (!since) return [];
    const [rows, no] = await Promise.all([
      this.prisma.transaction.findMany({
        where: { profileId, ...WHOLE, createdAt: { gte: since } },
        orderBy: { date: 'desc' },
        select: PAYMENT_SELECT,
      }),
      this.leftWhole(profileId),
    ]);
    const found = new Map<DividingRule, PaymentRow[]>();
    for (const row of rows) {
      const rule = rules.find((r) => this.fits(r, row));
      if (!rule?.dividesSince || row.createdAt < rule.dividesSince) continue;
      found.set(rule, [...(found.get(rule) ?? []), row]);
    }
    if (!found.size) return [];
    const usual = await this.usual(profileId);
    return [...found].flatMap(([rule, own]) => {
      const open = own
        .map((row) => ({
          row,
          d: this.divided(rule, row, usual(rule, row.id)),
        }))
        .filter(({ row, d }) => !no(rule.id, row, d));
      if (!open.length) return [];
      return [
        {
          rule: { id: rule.id, name: rule.name },
          typical: usual(rule, '').amount,
          transactions: open.map(({ d }) => d),
          newest: new Date(
            Math.max(...open.map(({ row }) => row.createdAt.getTime())),
          ),
        },
      ];
    });
  }

  // ---- One payment ----

  /**
   * For the window that divides one payment: what a rule says about it, or
   * else the words a new rule for such payments could look for.
   */
  async forPayment(transactionId: string, profileId: string) {
    const [row, rules] = await Promise.all([
      this.prisma.transaction.findFirst({
        where: { id: transactionId, profileId },
        select: PAYMENT_SELECT,
      }),
      this.rules(profileId),
    ]);
    if (!row) throw new NotFoundException('Transaction not found');
    const rule = rules.find((r) => this.fits(r, row));
    if (rule) {
      const parts = factsOf(rule.parts);
      return {
        rule: { id: rule.id, name: rule.name, parts },
        splits: divide(parts, row.amount.toNumber()),
        words: null,
      };
    }
    return {
      rule: null,
      splits: null,
      words: await this.wordsFor(row.description, profileId),
    };
  }

  /** Two words when they are there: one alone could catch strangers. */
  private async wordsFor(description: string, profileId: string) {
    const known = await this.prisma.transaction.findMany({
      where: { profileId, isTransfer: false, categoryId: { not: null } },
      select: { description: true, categoryId: true },
      orderBy: { date: 'desc' },
      take: 5000,
    });
    const phrases = phrasesOf(
      description,
      fillerWords(
        known.map((t) => ({
          payee: payeeOf(t.description),
          categoryId: t.categoryId!,
        })),
      ),
    );
    return (
      phrases.find((p) => p.split(' ').length === 2) ??
      phrases[0] ??
      description.trim().toLowerCase()
    );
  }

  /** The user made one whole again: a rule that fits it leaves it so. */
  async leaveWhole(transactionId: string, profileId: string) {
    const count = await this.prisma.categorizationRule.count({
      where: { profileId, parts: { some: {} } },
    });
    if (!count) return;
    const key = LEFT_WHOLE + transactionId;
    await this.prisma.dismissedSuggestion.upsert({
      where: { profileId_key: { profileId, key } },
      create: { profileId, key, until: null },
      update: { until: null },
    });
  }

  /**
   * After the amount of a payment changed, its splits have to add up to it
   * again: a pending one was booked at another amount, or the user corrected
   * it.
   */
  async amountChanged(transactionId: string) {
    const row = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      select: {
        amount: true,
        splits: { orderBy: { createdAt: 'asc' } },
        dividedByRule: {
          select: { parts: { orderBy: { position: 'asc' } } },
        },
      },
    });
    if (!row?.splits.length) return;
    const splits = row.splits.map((s) => ({
      amount: s.amount.toNumber(),
      categoryId: s.categoryId,
      costObjectId: s.costObjectId,
      description: s.description,
      exceptional: s.exceptional,
    }));
    const parts = row.dividedByRule?.parts ?? [];
    const now = refit(
      splits,
      row.amount.toNumber(),
      parts.length ? factsOf(parts) : null,
    );
    if (now === splits) return;
    // Divided again by the rule: the same parts, which know nothing of this
    const sameAs = (s: SplitFacts) =>
      splits.find(
        (old) =>
          old.categoryId === s.categoryId && old.description === s.description,
      )?.exceptional ?? false;
    await this.prisma.$transaction([
      this.prisma.transactionSplit.deleteMany({
        where: { parentId: transactionId },
      }),
      ...(now
        ? [
            this.prisma.transactionSplit.createMany({
              data: now.map((s) => ({
                exceptional: sameAs(s),
                ...s,
                parentId: transactionId,
              })),
            }),
          ]
        : [
            this.prisma.transaction.updateMany({
              where: { id: transactionId },
              data: {
                dividedByRuleId: null,
                exceptional: splits.every((s) => s.exceptional),
              },
            }),
          ]),
    ]);
  }
}
