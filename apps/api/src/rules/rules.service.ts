import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateRuleDto, RulePartDto } from './dto/create-rule.dto';
import { UpdateRuleDto } from './dto/update-rule.dto';
import { problemOf } from './division';
import { PARTS } from './divisions.service';
import { RuleEvaluatorService } from './rule-evaluator.service';
import { Transaction, RuleMode } from '../generated/client';

@Injectable()
export class RulesService {
  private readonly logger = new Logger(RulesService.name);

  constructor(
    private prisma: PrismaService,
    private ruleEvaluator: RuleEvaluatorService,
  ) {}

  async create(dto: CreateRuleDto, profileId: string) {
    const { parts, ...createRuleDto } = dto;
    if (parts?.length) {
      return this.createDividing(createRuleDto, parts, profileId);
    }
    this.logger.log(
      `[create] Creating rule "${createRuleDto.name}" for category ${createRuleDto.categoryId}`,
    );

    // Check if a similar rule already exists
    const existingRules = await this.prisma.categorizationRule.findMany({
      where: {
        profileId,
        categoryId: createRuleDto.categoryId,
        parts: { none: {} },
      },
      select: { id: true, name: true, conditionsJson: true },
    });

    this.logger.log(
      `[create] Found ${existingRules.length} existing rules for this category`,
    );

    const newNormalized = this.normalizeConditionsForComparison(
      JSON.parse(createRuleDto.conditionsJson),
    );
    this.logger.log(`[create] New rule normalized: ${newNormalized}`);

    for (const rule of existingRules) {
      const existingNormalized = this.normalizeConditionsForComparison(
        JSON.parse(rule.conditionsJson),
      );
      this.logger.log(
        `[create] Comparing with "${rule.name}": ${existingNormalized}`,
      );

      if (existingNormalized === newNormalized) {
        this.logger.warn(
          `Duplicate rule detected: "${createRuleDto.name}" has same conditions as existing rule "${rule.name}" (${rule.id})`,
        );
        throw new BadRequestException(
          `A similar rule already exists: "${rule.name}". Rules with identical conditions for the same category are not allowed.`,
        );
      }
    }

    this.logger.log(`[create] No duplicates found, creating rule`);
    return this.prisma.categorizationRule.create({
      data: { ...createRuleDto, profileId },
    });
  }

  async findAll(profileId: string, enabled?: boolean) {
    return this.prisma.categorizationRule.findMany({
      where: {
        profileId,
        ...(enabled !== undefined ? { enabled } : {}),
      },
      orderBy: { priority: 'desc' },
      include: { category: true, ...PARTS },
    });
  }

  /** One that divides: at most one for the same conditions. */
  private async createDividing(
    dto: Omit<CreateRuleDto, 'parts'>,
    parts: RulePartDto[],
    profileId: string,
  ) {
    await this.check(parts, profileId);
    const same = this.normalizeConditionsForComparison(
      JSON.parse(dto.conditionsJson),
    );
    const others = await this.prisma.categorizationRule.findMany({
      where: { profileId, parts: { some: {} } },
      select: { name: true, conditionsJson: true },
    });
    const twin = others.find(
      (r) =>
        this.normalizeConditionsForComparison(JSON.parse(r.conditionsJson)) ===
        same,
    );
    if (twin) {
      throw new BadRequestException(
        `A similar rule already exists: "${twin.name}". Change that one instead.`,
      );
    }
    return this.prisma.categorizationRule.create({
      data: {
        ...dto,
        categoryId: null,
        profileId,
        dividesSince: new Date(),
        parts: { create: this.rowsOf(parts) },
      },
      include: PARTS,
    });
  }

  private rowsOf(parts: RulePartDto[]) {
    return parts.map((p, position) => ({
      position,
      kind: p.kind,
      value: p.kind === 'REST' ? null : p.value,
      categoryId: p.categoryId ?? null,
      costObjectId: p.costObjectId ?? null,
      description: p.description?.trim() || null,
    }));
  }

  /** The parts add up, and what they name is the user's own. */
  private async check(parts: RulePartDto[], profileId: string) {
    const problem = problemOf(
      parts.map((p) => ({ kind: p.kind, value: p.value ?? null })),
    );
    if (problem) throw new BadRequestException(problem);
    const named = (ids: (string | null | undefined)[]) => [
      ...new Set(ids.filter((id): id is string => !!id)),
    ];
    const categories = named(parts.map((p) => p.categoryId));
    const costObjects = named(parts.map((p) => p.costObjectId));
    const [known, knownObjects] = await Promise.all([
      this.prisma.category.count({
        where: { id: { in: categories }, profileId },
      }),
      this.prisma.costObject.count({
        where: { id: { in: costObjects }, profileId },
      }),
    ]);
    if (known !== categories.length || knownObjects !== costObjects.length) {
      throw new BadRequestException(
        'A category or cost object of this rule no longer exists',
      );
    }
  }

  async findOne(id: string, profileId: string) {
    const rule = await this.prisma.categorizationRule.findFirst({
      where: { id, profileId },
      include: { category: true, ...PARTS },
    });
    if (!rule)
      throw new NotFoundException(
        `Rule with ID ${id} not found or access denied`,
      );
    return rule;
  }

  async update(id: string, profileId: string, dto: UpdateRuleDto) {
    const { parts, ...updateRuleDto } = dto;
    const rule = await this.findOne(id, profileId); // Verify ownership
    const divides = parts === undefined ? rule.parts.length : parts?.length;
    // It does one thing or the other
    if (divides) delete updateRuleDto.categoryId;
    if (parts?.length) await this.check(parts, profileId);
    const differs =
      parts !== undefined ||
      (['conditionsJson', 'categoryId', 'mode'] as const).some(
        (field) =>
          updateRuleDto[field] !== undefined &&
          updateRuleDto[field] !== rule[field],
      );
    return this.prisma.categorizationRule.update({
      where: { id },
      data: {
        ...updateRuleDto,
        ...(differs ? { changedAt: new Date() } : {}),
        ...(parts === undefined
          ? {}
          : parts?.length
            ? {
                categoryId: null,
                dividesSince: rule.dividesSince ?? new Date(),
                parts: { deleteMany: {}, create: this.rowsOf(parts) },
              }
            : { dividesSince: null, parts: { deleteMany: {} } }),
      },
    });
  }

  async remove(id: string, profileId: string) {
    const result = await this.prisma.categorizationRule.deleteMany({
      where: { id, profileId },
    });
    if (result.count === 0) {
      throw new NotFoundException('Rule not found or access denied');
    }
    return { success: true };
  }

  async reorder(ruleIds: string[], profileId: string) {
    // Determine max priority and count down
    // Or simpler: Assign priority = list length - index
    const total = ruleIds.length;

    // updateMany so the profile filter applies: ids from other profiles are
    // silently ignored instead of being reprioritised.
    const updates = ruleIds.map((id, index) =>
      this.prisma.categorizationRule.updateMany({
        where: { id, profileId },
        data: { priority: total - index },
      }),
    );

    return this.prisma.$transaction(updates);
  }

  async evaluateTransaction(transaction: Transaction, profileId: string) {
    // Disabled: too verbose during imports
    // this.logger.log(
    //   `Evaluating rules for transaction: ${transaction.description} (${transaction.amount})`,
    // );

    // Ensure we have account info if needed
    let txWithAccount = transaction as any;
    if (txWithAccount.accountId && !txWithAccount.account) {
      txWithAccount =
        (await this.prisma.transaction.findUnique({
          where: { id: transaction.id },
          include: { account: true },
        })) || transaction;
    }

    // Get all enabled rules ordered by priority FOR THIS PROFILE
    const rules = await this.prisma.categorizationRule.findMany({
      // Those that divide do their part next to these: see DivisionsService
      where: { profileId, enabled: true, parts: { none: {} } },
      orderBy: { priority: 'desc' },
    });

    // Disabled: too verbose during imports
    // this.logger.log(`Found ${rules.length} enabled rules to check`);

    // First match wins
    for (const rule of rules) {
      try {
        const isMatch = this.ruleEvaluator.matches(txWithAccount, rule);
        // Disabled: too verbose during imports
        // this.logger.debug(
        //   `Checking rule "${rule.name}" (ID: ${rule.id}): ${isMatch ? 'MATCH' : 'NO MATCH'}`,
        // );

        if (isMatch) {
          // Update match statistics
          await this.prisma.categorizationRule.update({
            where: { id: rule.id },
            data: {
              matchCount: { increment: 1 },
              lastMatched: new Date(),
            },
          });

          // Disabled: too verbose during imports
          // this.logger.log(
          //   `Transaction "${transaction.description}" matched rule "${rule.name}" -> Category: ${rule.categoryId}`,
          // );

          return {
            rule,
            categoryId: rule.categoryId,
            mode: rule.mode,
          };
        }
      } catch (err) {
        this.logger.error(
          `Error evaluating rule "${rule.name}": ${err.message}`,
        );
      }
    }

    // Disabled: too verbose during imports
    // this.logger.log('No rules matched this transaction');
    return null;
  }

  async testRule(conditionsJson: string, profileId: string, limit = 100) {
    // Fetch recent transactions of this profile only
    const transactions = await this.prisma.transaction.findMany({
      where: { profileId },
      take: 1000,
      orderBy: { date: 'desc' },
      include: { category: true },
    });

    // Evaluate each
    const matches: Transaction[] = [];
    for (const tx of transactions) {
      if (this.ruleEvaluator.matchesConditions(tx, conditionsJson)) {
        matches.push(tx);
        if (matches.length >= limit) break;
      }
    }

    return matches;
  }

  /**
   * Normalizes rule conditions for comparison.
   * Extracts key condition values and sorts them for consistent comparison.
   */
  private normalizeConditionsForComparison(conditions: any): string {
    if (!conditions || !conditions.conditions) return '';

    // Extract condition values and sort them
    const values = conditions.conditions
      .map((c: any) => `${c.field}:${c.operator}:${c.value}`.toLowerCase())
      .sort()
      .join('|');

    return values;
  }

  async applyToExisting(id: string, profileId: string) {
    const rule = await this.prisma.categorizationRule.findFirst({
      where: { id, profileId },
      include: { _count: { select: { parts: true } } },
    });
    if (!rule) throw new NotFoundException('Rule not found');
    if (rule._count?.parts) {
      throw new BadRequestException(
        'This rule divides payments. Choose which ones first.',
      );
    }

    // Get all uncategorized transactions of this profile
    const transactions = await this.prisma.transaction.findMany({
      where: { profileId, categoryId: null },
      include: { account: true },
    });

    let count = 0;
    for (const tx of transactions) {
      if (this.ruleEvaluator.matches(tx, rule)) {
        const updateData: any = { suggestedByRuleId: rule.id };
        if (rule.mode === RuleMode.AUTO_APPLY && rule.categoryId) {
          updateData.categoryId = rule.categoryId;
        }

        await this.prisma.transaction.update({
          where: { id: tx.id },
          data: updateData,
        });
        count++;
      }
    }

    // Update rule stats
    await this.prisma.categorizationRule.update({
      where: { id },
      data: {
        matchCount: { increment: count },
        lastMatched: new Date(),
      },
    });

    return {
      matchCount: count,
      matched: count, // Alias for compatibility
    };
  }
}
