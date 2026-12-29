import { Test, TestingModule } from '@nestjs/testing';
import { CategoriesService } from './categories.service';
import { PrismaService } from '../prisma/prisma.service';
import { createPrismaMock, PrismaMock } from '../test/prisma-mock.factory';
import { Prisma } from '../generated/client';
import { BudgetsService } from '../budgets/budgets.service';
import { createMockCategory } from '../test/fixtures';

describe('CategoriesService', () => {
  let service: CategoriesService;
  let prismaMock: PrismaMock;
  const profileId = 'profile-1';
  const budgets = { getBudget: jest.fn(), setBudget: jest.fn() };

  beforeEach(async () => {
    prismaMock = createPrismaMock();
    jest.resetAllMocks();
    budgets.getBudget.mockResolvedValue({
      budget: 500,
      budgetPeriod: 'MONTHLY',
      budgetRollover: true,
    });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CategoriesService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: BudgetsService, useValue: budgets },
      ],
    }).compile();

    service = module.get<CategoriesService>(CategoriesService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('create', () => {
    it('should create a category', async () => {
      const dto = { name: 'Groceries', icon: '🛒', type: 'EXPENSE' };
      const mockResult = createMockCategory({
        id: 'new-cat',
        name: 'Groceries',
      });
      prismaMock.category.create.mockResolvedValue(mockResult);

      const result = await service.create(dto as any, profileId);

      expect(result.name).toBe('Groceries');
      expect(prismaMock.category.create).toHaveBeenCalledWith({
        data: { ...dto, profileId },
      });
    });

    it('is as essential as the category it belongs to', async () => {
      const dto = { name: 'Bakery', type: 'EXPENSE', parentId: 'food' };
      prismaMock.category.create.mockResolvedValue(createMockCategory({}));
      for (const isEssential of [true, false]) {
        prismaMock.category.findFirst.mockResolvedValue({
          isEssential,
        } as never);
        await service.create(dto as any, profileId);
        expect(prismaMock.category.create).toHaveBeenLastCalledWith({
          data: { ...dto, ...(isEssential && { isEssential }), profileId },
        });
      }
    });

    it('is a cost of the same home or car as it', async () => {
      const dto = { name: 'Charging', type: 'EXPENSE', parentId: 'fuel' };
      prismaMock.category.create.mockResolvedValue(createMockCategory({}));
      const cost = { assetId: 'car', isFuel: true };
      prismaMock.category.findFirst.mockResolvedValue(cost as never);
      await service.create(dto as any, profileId);
      expect(prismaMock.category.create).toHaveBeenLastCalledWith({
        data: { ...dto, ...cost, profileId },
      });
    });
  });

  describe('findAll', () => {
    const stored = {
      budgetPeriod: 'MONTHLY',
      budgetRolloverFrom: null,
      budgetHistory: [
        {
          untilMonth: '2026-05',
          budget: new Prisma.Decimal(300),
          period: 'MONTHLY',
          rolloverFrom: null,
        },
      ],
    };

    it('gives each budget as it stood in the month asked for', async () => {
      prismaMock.category.findMany.mockResolvedValue([
        { ...createMockCategory(), ...stored },
      ]);

      const [may] = await service.findAll(profileId, undefined, '2026-05');
      expect(may).toMatchObject({
        budget: 300,
        budgetPeriod: 'MONTHLY',
        budgetRollover: false,
        budgetNext: { from: '2026-06', budget: 500 },
      });
      expect(may).not.toHaveProperty('budgetHistory');

      const [june] = await service.findAll(profileId, undefined, '2026-06');
      expect(june).toMatchObject({ budget: 500, budgetNext: null });
    });

    it('should return all categories', async () => {
      const mockCategories = [
        { ...createMockCategory({ id: 'cat-1' }), ...stored },
        { ...createMockCategory({ id: 'cat-2' }), ...stored },
      ];
      prismaMock.category.findMany.mockResolvedValue(mockCategories);

      const result = await service.findAll(profileId);

      expect(result).toHaveLength(2);
      expect(prismaMock.category.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { profileId },
        }),
      );
    });

    it('should filter by type when specified', async () => {
      prismaMock.category.findMany.mockResolvedValue([]);

      await service.findAll(profileId, 'EXPENSE' as any);

      expect(prismaMock.category.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { profileId, type: 'EXPENSE' },
        }),
      );
    });
  });

  describe('update', () => {
    it('should update a category', async () => {
      const existingCat = createMockCategory({ id: 'cat-1' });
      const updatedCat = createMockCategory({ name: 'Updated Name' });
      prismaMock.category.findFirst.mockResolvedValue(existingCat);
      prismaMock.category.update.mockResolvedValue(updatedCat);

      const result = await service.update('cat-1', profileId, {
        name: 'Updated Name',
      });

      expect(result.name).toBe('Updated Name');
      expect(prismaMock.category.findFirst).toHaveBeenCalledWith({
        where: { id: 'cat-1', profileId },
      });
      expect(prismaMock.category.update).toHaveBeenCalledWith({
        where: { id: 'cat-1' },
        data: { name: 'Updated Name' },
      });
    });

    it('sends a new budget through the budget history', async () => {
      const cat = createMockCategory({ id: 'cat-1' });
      prismaMock.category.findFirst.mockResolvedValue(cat);
      prismaMock.category.update.mockResolvedValue(cat);
      budgets.setBudget.mockResolvedValue({ budget: null });

      const result = await service.update('cat-1', profileId, {
        name: 'Food',
        budget: null,
      });

      expect(prismaMock.category.update).toHaveBeenCalledWith({
        where: { id: 'cat-1' },
        data: { name: 'Food' },
      });
      expect(budgets.setBudget).toHaveBeenCalledWith(
        'cat-1',
        {
          amount: null,
          period: 'MONTHLY',
          rollover: true,
          month: new Date().toISOString().slice(0, 7),
        },
        profileId,
      );
      expect(result.budget).toBeNull();
    });

    it('leaves the history alone when the budget is the same', async () => {
      const cat = createMockCategory({ id: 'cat-1' });
      prismaMock.category.findFirst.mockResolvedValue(cat);
      prismaMock.category.update.mockResolvedValue(cat);

      await service.update('cat-1', profileId, { budget: 500 });

      expect(budgets.setBudget).not.toHaveBeenCalled();
    });

    it('should throw when category does not belong to profile', async () => {
      prismaMock.category.findFirst.mockResolvedValue(null);

      await expect(
        service.update('cat-1', profileId, { name: 'Updated Name' }),
      ).rejects.toThrow('Category not found or access denied');
      expect(prismaMock.category.update).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('should delete a category', async () => {
      prismaMock.category.deleteMany.mockResolvedValue({ count: 1 });

      const result = await service.remove('cat-1', profileId);

      expect(result).toEqual({ success: true });
      expect(prismaMock.category.deleteMany).toHaveBeenCalledWith({
        where: { id: 'cat-1', profileId },
      });
    });

    it('should throw when nothing was deleted', async () => {
      prismaMock.category.deleteMany.mockResolvedValue({ count: 0 });

      await expect(service.remove('cat-1', profileId)).rejects.toThrow(
        'Category not found or access denied',
      );
    });
  });
});
