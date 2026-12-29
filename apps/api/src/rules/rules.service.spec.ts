import { Test, TestingModule } from '@nestjs/testing';
import { RulesService } from './rules.service';
import { PrismaService } from '../prisma/prisma.service';
import { RuleEvaluatorService } from './rule-evaluator.service';
import { Transaction, CategorizationRule, RuleMode } from '../generated/client';

describe('RulesService', () => {
  let service: RulesService;

  const mockPrismaService = {
    transaction: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
    },
    categorizationRule: {
      create: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    $transaction: jest.fn(),
  };

  const mockRuleEvaluator = {
    matches: jest.fn(),
    matchesConditions: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RulesService,
        { provide: PrismaService, useValue: mockPrismaService },
        { provide: RuleEvaluatorService, useValue: mockRuleEvaluator },
      ],
    }).compile();

    service = module.get<RulesService>(RulesService);

    // Reset all mocks before each test
    jest.clearAllMocks();

    // Default empty result for the lookup of duplicates
    mockPrismaService.categorizationRule.findMany.mockResolvedValue([]);
  });

  describe('applyToExisting', () => {
    it('should apply rule to uncategorized transactions', async () => {
      const ruleId = 'rule-1';
      const mockRule: CategorizationRule = {
        id: ruleId,
        name: 'Test Rule',
        description: null,
        enabled: true,
        priority: 0,
        categoryId: 'cat-1',
        profileId: 'profile-1',
        mode: RuleMode.AUTO_APPLY,
        conditionsJson: JSON.stringify({
          operator: 'AND',
          conditions: [
            { field: 'description', operator: 'contains', value: 'test' },
          ],
        }),
        matchCount: 0,
        lastMatched: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const mockTransactions: Partial<Transaction>[] = [
        {
          id: 'tx-1',
          description: 'test transaction',
          categoryId: null,
          amount: 100 as any,
        },
        {
          id: 'tx-2',
          description: 'another test',
          categoryId: null,
          amount: 50 as any,
        },
      ];

      mockPrismaService.categorizationRule.findFirst.mockResolvedValue(
        mockRule,
      );
      mockPrismaService.transaction.findMany.mockResolvedValue(
        mockTransactions,
      );
      mockPrismaService.transaction.update.mockResolvedValue({});
      mockPrismaService.categorizationRule.update.mockResolvedValue({});
      mockRuleEvaluator.matches.mockReturnValue(true);

      const result = await service.applyToExisting(ruleId, 'profile-1');

      expect(result.matchCount).toBe(2);
      expect(
        mockPrismaService.categorizationRule.findFirst,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: ruleId, profileId: 'profile-1' },
        }),
      );
      expect(mockPrismaService.transaction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { profileId: 'profile-1', categoryId: null },
        }),
      );
      expect(mockPrismaService.transaction.update).toHaveBeenCalledTimes(2);
      expect(mockPrismaService.transaction.update).toHaveBeenCalledWith({
        where: { id: 'tx-1' },
        data: expect.objectContaining({
          suggestedByRuleId: ruleId,
          categoryId: 'cat-1',
        }),
      });
    });
  });

  describe('create', () => {
    it('should create a new rule', async () => {
      const createDto = {
        name: 'Test Rule',
        conditionsJson: JSON.stringify({ operator: 'AND', conditions: [] }),
        categoryId: 'cat-1',
        mode: RuleMode.SUGGEST,
      };

      mockPrismaService.categorizationRule.create.mockResolvedValue({
        id: 'rule-1',
        ...createDto,
      });

      const result = await service.create(createDto as any, 'profile-1');

      expect(result.id).toBe('rule-1');
      expect(
        mockPrismaService.categorizationRule.findMany,
      ).toHaveBeenCalledWith({
        where: {
          profileId: 'profile-1',
          categoryId: 'cat-1',
          parts: { none: {} },
        },
        select: { id: true, name: true, conditionsJson: true },
      });
      expect(mockPrismaService.categorizationRule.create).toHaveBeenCalledWith({
        data: { ...createDto, profileId: 'profile-1' },
      });
    });
  });

  describe('update', () => {
    const rule = {
      id: 'r1',
      categoryId: 'c1',
      mode: 'SUGGEST',
      name: 'Old',
      parts: [],
    };
    const dataFor = async (dto: object) => {
      mockPrismaService.categorizationRule.findFirst.mockResolvedValue(rule);
      await service.update('r1', 'profile-1', dto);
      return mockPrismaService.categorizationRule.update.mock.calls[0][0].data;
    };

    it('remembers when what it does changed', async () => {
      expect(await dataFor({ categoryId: 'c2' })).toEqual({
        categoryId: 'c2',
        changedAt: expect.any(Date),
      });
    });

    it('does not count a new name, or the same category again', async () => {
      const dto = { name: 'New', categoryId: 'c1' };
      expect(await dataFor(dto)).toEqual(dto);
    });
  });

  describe('testRule', () => {
    it('should return matching transactions', async () => {
      const conditionsJson = JSON.stringify({
        operator: 'AND',
        conditions: [
          { field: 'description', operator: 'contains', value: 'test' },
        ],
      });

      const mockTransactions = [
        { id: 'tx-1', description: 'test transaction' },
        { id: 'tx-2', description: 'another test' },
        { id: 'tx-3', description: 'no match' },
      ];

      mockPrismaService.transaction.findMany.mockResolvedValue(
        mockTransactions,
      );
      mockRuleEvaluator.matchesConditions
        .mockReturnValueOnce(true)
        .mockReturnValueOnce(true)
        .mockReturnValueOnce(false);

      const result = await service.testRule(conditionsJson, 10);

      expect(result.length).toBe(2);
      expect(result[0].id).toBe('tx-1');
      expect(result[1].id).toBe('tx-2');
    });
  });
});
