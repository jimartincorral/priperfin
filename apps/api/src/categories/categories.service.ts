import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { CreateCategoryDto } from './create-category.dto';
import { UpdateCategoryDto } from './update-category.dto';
import { PrismaService } from '../prisma/prisma.service';
import { CategoryType } from '../generated/client';
import { BudgetsService } from '../budgets/budgets.service';
import {
  BUDGET_SELECT,
  budgetInMonth,
  BudgetRecord,
} from '../budgets/budget-records';
import { Month, monthOf } from '../budgets/budget-engine';

@Injectable()
export class CategoriesService {
  private readonly logger = new Logger(CategoriesService.name);

  constructor(
    private prisma: PrismaService,
    private budgets: BudgetsService,
  ) {}

  async create(createCategoryDto: CreateCategoryDto, profileId: string) {
    this.logger.log(`Creating category: ${JSON.stringify(createCategoryDto)}`);
    try {
      // What is split off a category stays as essential as it was, and a cost
      // of the same home or car
      const parent = createCategoryDto.parentId
        ? await this.prisma.category.findFirst({
            where: { id: createCategoryDto.parentId, profileId },
            select: { isEssential: true, assetId: true, isFuel: true },
          })
        : null;
      const result = await this.prisma.category.create({
        data: {
          ...createCategoryDto,
          ...(parent?.isEssential && { isEssential: true }),
          ...(parent?.assetId && {
            assetId: parent.assetId,
            isFuel: parent.isFuel,
          }),
          profileId,
        },
      });
      this.logger.log(`Category created: ${result.id}`);
      return result;
    } catch (e) {
      this.logger.error('Error creating category:', e);
      throw e;
    }
  }

  /** Every category, with its budget as it stands in `month`. */
  async findAll(
    profileId: string,
    type?: CategoryType,
    month: Month = monthOf(new Date()),
  ) {
    const categories = await this.prisma.category.findMany({
      where: {
        profileId,
        ...(type ? { type } : {}),
      },
      include: { budgetHistory: BUDGET_SELECT.budgetHistory },
      orderBy: [{ type: 'asc' }, { parentId: 'asc' }, { name: 'asc' }],
    });
    return categories.map((category) => withBudget(category, month));
  }

  async update(id: string, profileId: string, dto: UpdateCategoryDto) {
    // Verify ownership before updating
    const category = await this.prisma.category.findFirst({
      where: { id, profileId },
    });

    if (!category) {
      throw new NotFoundException('Category not found or access denied');
    }

    const { budget, ...fields } = dto;
    const updated = await this.prisma.category.update({
      where: { id },
      data: fields,
    });

    // A budget has a history, which only BudgetsService may write. Sent here,
    // it is a plain "from this month on".
    const month = monthOf(new Date());
    const current = await this.budgets.getBudget(id, month, profileId);
    if (
      budget === undefined ||
      (budget || null) === current.budget ||
      updated.type !== 'EXPENSE'
    ) {
      return { ...updated, ...current };
    }
    const changed = await this.budgets.setBudget(
      id,
      {
        amount: budget,
        period: current.budgetPeriod,
        rollover: current.budgetRollover,
        month,
      },
      profileId,
    );
    return { ...updated, ...changed };
  }

  async remove(id: string, profileId: string) {
    this.logger.log(`Removing category ${id}...`);
    try {
      // Verify ownership before deleting
      const result = await this.prisma.category.deleteMany({
        where: { id, profileId },
      });

      if (result.count === 0) {
        throw new NotFoundException('Category not found or access denied');
      }

      this.logger.log(`Removed category ${id}`);
      return { success: true };
    } catch (e) {
      this.logger.error(`Failed to remove category ${id}`, e);
      throw e;
    }
  }
}

/** The stored budget fields replaced by what applies in one month. */
function withBudget<T extends BudgetRecord>(category: T, month: Month) {
  const { budgetHistory, ...rest } = category;
  return { ...rest, ...budgetInMonth({ ...rest, budgetHistory }, month) };
}
