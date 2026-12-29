import { Test, TestingModule } from '@nestjs/testing';
import { TransactionsService } from './transactions.service';
import { DateFilterMode } from './get-transactions.dto';
import { CashService } from '../cash/cash.service';
import { LoansService } from '../loans/loans.service';
import { WITHOUT_CATEGORY } from './without-category';
import { DivisionsService } from '../rules/divisions.service';
import { divisionsMock } from '../test/divisions-mock';
import { RulesService } from '../rules/rules.service';
import { payeesMock } from '../test/payees-mock';
import { PayeesService } from '../payees/payees.service';
import { PrismaService } from '../prisma/prisma.service';
import { NotFoundException, BadRequestException } from '@nestjs/common';
import { createPrismaMock, PrismaMock } from '../test/prisma-mock.factory';
import {
  createMockTransaction,
  createMockAccount,
  createMockTransactionSplit,
} from '../test/fixtures';
import { Prisma, RuleMode } from '../generated/client';

const Decimal = Prisma.Decimal;

describe('TransactionsService', () => {
  let service: TransactionsService;
  let prismaMock: PrismaMock;
  let rulesServiceMock: { evaluateTransaction: jest.Mock };
  let loansMock: { settle: jest.Mock; followPayments: jest.Mock };
  let cashMock: { settle: jest.Mock; follow: jest.Mock; takeOut: jest.Mock };
  let divisions: ReturnType<typeof divisionsMock>;

  beforeEach(async () => {
    prismaMock = createPrismaMock();
    divisions = divisionsMock();
    rulesServiceMock = {
      evaluateTransaction: jest.fn(),
    };
    loansMock = { settle: jest.fn(), followPayments: jest.fn() };
    cashMock = { settle: jest.fn(), follow: jest.fn(), takeOut: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TransactionsService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: RulesService, useValue: rulesServiceMock },
        { provide: LoansService, useValue: loansMock },
        { provide: CashService, useValue: cashMock },
        { provide: PayeesService, useValue: payeesMock() },
        { provide: DivisionsService, useValue: divisions },
      ],
    }).compile();

    service = module.get<TransactionsService>(TransactionsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  // ============================================
  // create() Tests
  // ============================================
  describe('create', () => {
    it('should create transaction and apply rule suggestion (AUTO_APPLY)', async () => {
      const tx = createMockTransaction({ id: 'new-tx', categoryId: null });
      prismaMock.transaction.create.mockResolvedValue(tx);

      rulesServiceMock.evaluateTransaction.mockResolvedValue({
        rule: { id: 'rule-1' },
        categoryId: 'cat-1',
        mode: RuleMode.AUTO_APPLY,
      });

      const dto = {
        date: '2025-01-15',
        amount: -50,
        description: 'Test Create',
      };

      await service.create(dto as any, 'profile-1');

      expect(prismaMock.transaction.create).toHaveBeenCalled();
      expect(prismaMock.transaction.update).toHaveBeenCalledWith({
        where: { id: 'new-tx' },
        data: {
          suggestedRule: { connect: { id: 'rule-1' } },
          category: { connect: { id: 'cat-1' } },
        },
      });
    });

    it('should create transaction and link suggestion (SUGGEST)', async () => {
      const tx = createMockTransaction({ id: 'new-tx', categoryId: null });
      prismaMock.transaction.create.mockResolvedValue(tx);

      rulesServiceMock.evaluateTransaction.mockResolvedValue({
        rule: { id: 'rule-1' },
        categoryId: 'cat-1',
        mode: RuleMode.SUGGEST,
      });

      const dto = {
        date: '2025-01-15',
        amount: -50,
        description: 'Test Create',
      };

      await service.create(dto as any, 'profile-1');

      expect(prismaMock.transaction.create).toHaveBeenCalled();
      expect(prismaMock.transaction.update).toHaveBeenCalledWith({
        where: { id: 'new-tx' },
        data: {
          suggestedRule: { connect: { id: 'rule-1' } },
        },
      });
    });
  });

  // ============================================
  // getAccountBalance() Tests
  // ============================================
  describe('getAccountBalance', () => {
    it('should return correct balance for DEBIT account', async () => {
      const account = createMockAccount({
        id: 'acc-1',
        type: 'DEBIT',
        initialBalance: new Decimal(1000),
      });

      prismaMock.account.findFirst.mockResolvedValue(account);
      prismaMock.transaction.aggregate.mockResolvedValue({
        _sum: { amount: new Decimal(-200) },
      });

      const result = await service.getAccountBalance('acc-1', 'profile-1');

      // DEBIT: balance = initialBalance + txSum = 1000 + (-200) = 800
      expect(result.balance).toBe(800);
      expect(result.type).toBe('DEBIT');
      expect(result.accountName).toBe('Checking Account');
    });

    it('should return correct balance for CREDIT account', async () => {
      const account = createMockAccount({
        id: 'acc-2',
        name: 'Credit Card',
        type: 'CREDIT',
        initialBalance: new Decimal(0),
      });

      prismaMock.account.findFirst.mockResolvedValue(account);
      prismaMock.transaction.aggregate.mockResolvedValue({
        _sum: { amount: new Decimal(-500) },
      });

      const result = await service.getAccountBalance('acc-2', 'profile-1');

      // CREDIT: owed = initialBalance - txSum = 0 - (-500) = 500 (owed)
      expect(result.balance).toBe(500);
      expect(result.type).toBe('CREDIT');
      expect(result.accountName).toBe('Credit Card');
    });

    it('should return zero balance for non-existent account', async () => {
      prismaMock.account.findFirst.mockResolvedValue(null);

      const result = await service.getAccountBalance(
        'non-existent',
        'profile-1',
      );

      expect(result.balance).toBe(0);
      expect(result.type).toBe('DEBIT');
    });

    it('should handle empty transaction set correctly', async () => {
      const account = createMockAccount({
        id: 'acc-1',
        initialBalance: new Decimal(500),
      });

      prismaMock.account.findFirst.mockResolvedValue(account);
      prismaMock.transaction.aggregate.mockResolvedValue({
        _sum: { amount: null },
      });

      const result = await service.getAccountBalance('acc-1', 'profile-1');

      // No transactions: balance = initialBalance = 500
      expect(result.balance).toBe(500);
    });

    it('should handle positive and negative transactions for DEBIT account', async () => {
      const account = createMockAccount({
        id: 'acc-1',
        type: 'DEBIT',
        initialBalance: new Decimal(1000),
      });

      prismaMock.account.findFirst.mockResolvedValue(account);
      // Net: +500 income, -300 expense = +200
      prismaMock.transaction.aggregate.mockResolvedValue({
        _sum: { amount: new Decimal(200) },
      });

      const result = await service.getAccountBalance('acc-1', 'profile-1');

      expect(result.balance).toBe(1200); // 1000 + 200
    });
  });

  // ============================================
  // generateHash() Tests
  // ============================================
  describe('generateHash', () => {
    it('should generate consistent hash for same input', () => {
      const dto = {
        date: '2025-01-15',
        amount: -50.0,
        description: 'Test Transaction',
      };

      const hash1 = service.generateHash(dto as any);
      const hash2 = service.generateHash(dto as any);

      expect(hash1).toBe(hash2);
      expect(hash1).toHaveLength(64); // SHA-256 hex length
    });

    it('should generate different hash for different amounts', () => {
      const dto1 = { date: '2025-01-15', amount: -50.0, description: 'Test' };
      const dto2 = { date: '2025-01-15', amount: -51.0, description: 'Test' };

      const hash1 = service.generateHash(dto1 as any);
      const hash2 = service.generateHash(dto2 as any);

      expect(hash1).not.toBe(hash2);
    });

    it('should generate different hash for different dates', () => {
      const dto1 = { date: '2025-01-15', amount: -50.0, description: 'Test' };
      const dto2 = { date: '2025-01-16', amount: -50.0, description: 'Test' };

      expect(service.generateHash(dto1 as any)).not.toBe(
        service.generateHash(dto2 as any),
      );
    });
  });

  // ============================================
  // createSplits() Tests
  // ============================================
  describe('createSplits', () => {
    it('should create splits that sum to parent amount', async () => {
      const transaction = createMockTransaction({
        id: 'tx-1',
        amount: new Decimal(-100),
        splits: [],
      });

      prismaMock.transaction.findFirst.mockResolvedValue(transaction);
      prismaMock.$transaction.mockImplementation(
        async (callback: (tx: any) => Promise<unknown>) => {
          const txMock = {
            transactionSplit: { createMany: jest.fn() },
            transaction: {
              findUnique: jest.fn().mockResolvedValue({
                ...transaction,
                splits: [
                  { id: 's1', amount: new Decimal(-60) },
                  { id: 's2', amount: new Decimal(-40) },
                ],
              }),
            },
          };
          return callback(txMock);
        },
      );

      const dto = {
        splits: [
          { amount: -60, categoryId: 'cat-1' },
          { amount: -40, categoryId: 'cat-2' },
        ],
      };

      const result = await service.createSplits('tx-1', dto, 'profile-1');
      expect(result).not.toBeNull();
      expect(result!.splits).toHaveLength(2);
    });

    it('should reject splits that do not sum correctly', async () => {
      const transaction = createMockTransaction({
        id: 'tx-1',
        amount: new Decimal(-100),
        splits: [],
      });

      prismaMock.transaction.findFirst.mockResolvedValue(transaction);

      const dto = {
        splits: [
          { amount: -60, categoryId: 'cat-1' },
          { amount: -30, categoryId: 'cat-2' }, // Sum: -90, parent: -100
        ],
      };

      await expect(
        service.createSplits('tx-1', dto, 'profile-1'),
      ).rejects.toThrow(BadRequestException);
    });

    it('should allow splits within 0.01 tolerance', async () => {
      const transaction = createMockTransaction({
        id: 'tx-1',
        amount: new Decimal(-100),
        splits: [],
      });

      prismaMock.transaction.findFirst.mockResolvedValue(transaction);
      prismaMock.$transaction.mockImplementation(
        async (callback: (tx: any) => Promise<unknown>) => {
          const txMock = {
            transactionSplit: { createMany: jest.fn() },
            transaction: {
              findUnique: jest.fn().mockResolvedValue(transaction),
            },
          };
          return callback(txMock);
        },
      );

      const dto = {
        splits: [
          { amount: -60.005, categoryId: 'cat-1' },
          { amount: -39.999, categoryId: 'cat-2' }, // Sum: -100.004, diff: 0.004
        ],
      };

      // Should not throw - within tolerance
      await expect(
        service.createSplits('tx-1', dto, 'profile-1'),
      ).resolves.toBeDefined();
    });

    it('should throw NotFoundException for non-existent transaction', async () => {
      prismaMock.transaction.findFirst.mockResolvedValue(null);

      const dto = { splits: [{ amount: -50, categoryId: 'cat-1' }] };

      await expect(
        service.createSplits('non-existent', dto, 'profile-1'),
      ).rejects.toThrow(NotFoundException);
    });

    it('should reject if transaction already has splits', async () => {
      const transaction = createMockTransaction({
        id: 'tx-1',
        amount: new Decimal(-100),
        splits: [
          createMockTransactionSplit({
            id: 'existing-split',
            parentId: 'tx-1',
            amount: new Decimal(-100),
          }),
        ],
      });

      prismaMock.transaction.findFirst.mockResolvedValue(transaction);

      const dto = { splits: [{ amount: -100, categoryId: 'cat-1' }] };

      await expect(
        service.createSplits('tx-1', dto, 'profile-1'),
      ).rejects.toThrow(BadRequestException);
    });
  });

  // ============================================
  // updateSplits() Tests
  // ============================================
  describe('updateSplits', () => {
    it('should update splits successfully', async () => {
      const transaction = createMockTransaction({
        id: 'tx-1',
        amount: new Decimal(-100),
      });

      prismaMock.transaction.findFirst.mockResolvedValue(transaction);
      prismaMock.$transaction.mockImplementation(
        async (callback: (tx: any) => Promise<unknown>) => {
          const txMock = {
            transactionSplit: {
              deleteMany: jest.fn(),
              createMany: jest.fn(),
            },
            transaction: {
              findUnique: jest.fn().mockResolvedValue({
                ...transaction,
                splits: [{ id: 's1', amount: new Decimal(-100) }],
              }),
              updateMany: jest.fn(),
            },
          };
          return callback(txMock);
        },
      );

      const dto = { splits: [{ amount: -100, categoryId: 'cat-new' }] };

      const result = await service.updateSplits('tx-1', dto, 'profile-1');
      expect(result).not.toBeNull();
      expect(result!.splits).toHaveLength(1);
    });

    it('should reject updates with incorrect sum', async () => {
      const transaction = createMockTransaction({
        id: 'tx-1',
        amount: new Decimal(-100),
      });

      prismaMock.transaction.findFirst.mockResolvedValue(transaction);

      const dto = { splits: [{ amount: -50, categoryId: 'cat-1' }] };

      await expect(
        service.updateSplits('tx-1', dto, 'profile-1'),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw NotFoundException for non-existent transaction', async () => {
      prismaMock.transaction.findFirst.mockResolvedValue(null);

      const dto = { splits: [{ amount: -100, categoryId: 'cat-1' }] };

      await expect(
        service.updateSplits('non-existent', dto, 'profile-1'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // ============================================
  // createMany() Tests
  // ============================================
  describe('createMany', () => {
    beforeEach(() => {
      prismaMock.account.findMany.mockResolvedValue([]);
    });

    it('should create transactions', async () => {
      prismaMock.transaction.findMany.mockResolvedValue([]); // No existing
      prismaMock.transaction.createMany.mockResolvedValue({ count: 1 });
      rulesServiceMock.evaluateTransaction.mockResolvedValue(null);

      const dtos = [
        {
          date: '2025-01-15',
          amount: -50,
          description: 'Test',
        },
      ];

      const result = await service.createMany(
        dtos as any,
        true,
        [],
        'profile-1',
      );

      expect(result.newCount).toBe(1);
    });

    it('should identify duplicates by externalId', async () => {
      const existingTx = { externalId: 'hash123' };
      prismaMock.transaction.findMany.mockResolvedValue([existingTx]);
      rulesServiceMock.evaluateTransaction.mockResolvedValue(null);

      const dtos = [
        {
          date: '2025-01-15',
          amount: -50,
          description: 'Test',
          externalId: 'hash123',
        },
      ];

      const result = await service.createMany(
        dtos as any,
        false,
        [],
        'profile-1',
      );

      expect(result.duplicateCount).toBe(1);
      expect(result.duplicates).toHaveLength(1);
    });

    it('should record the last-import marker once rules divided what arrived', async () => {
      const steps: string[] = [];
      divisions.follow.mockImplementation(() => steps.push('divide'));
      prismaMock.transaction.count.mockImplementation(() => {
        steps.push('count');
        return 1;
      });
      prismaMock.transaction.findMany.mockResolvedValue([]);
      prismaMock.transaction.createMany.mockResolvedValue({ count: 2 });
      prismaMock.setting.upsert.mockResolvedValue({});
      prismaMock.category.findMany.mockResolvedValue([{ id: 'cat-1' }]);
      rulesServiceMock.evaluateTransaction.mockResolvedValue(null);

      await service.createMany(
        [
          {
            date: '2025-01-15',
            amount: -50,
            description: 'A',
            categoryId: null,
          },
          {
            date: '2025-01-16',
            amount: -5,
            description: 'B',
            categoryId: 'cat-1',
          },
        ] as any,
        true,
        [],
        'profile-1',
      );

      expect(prismaMock.setting.upsert).toHaveBeenCalledTimes(1);
      const call = prismaMock.setting.upsert.mock.calls[0][0];
      expect(call.where).toEqual({ key: 'ha_last_import_profile_profile-1' });
      const marker = JSON.parse(call.create.value);
      expect(marker.newCount).toBe(2);
      expect(marker.uncategorizedCount).toBe(1);
      expect(steps).toEqual(['divide', 'count']);
      const { where } = prismaMock.transaction.count.mock.calls[0][0];
      expect(where).toMatchObject({
        profileId: 'profile-1',
        externalId: { in: [expect.any(String), expect.any(String)] },
        ...WITHOUT_CATEGORY,
      });
      expect(typeof marker.at).toBe('string');
    });

    it('should not record a marker when nothing was inserted', async () => {
      prismaMock.transaction.findMany.mockResolvedValue([]);
      prismaMock.transaction.createMany.mockResolvedValue({ count: 0 });
      rulesServiceMock.evaluateTransaction.mockResolvedValue(null);

      await service.createMany(
        [{ date: '2025-01-15', amount: -50, description: 'A' }] as any,
        true,
        [],
        'profile-1',
      );

      expect(prismaMock.setting.upsert).not.toHaveBeenCalled();
    });

    it('should give in-batch repeats distinct externalIds when forced', async () => {
      prismaMock.transaction.findMany.mockResolvedValue([]);
      prismaMock.transaction.createMany.mockResolvedValue({ count: 2 });
      rulesServiceMock.evaluateTransaction.mockResolvedValue(null);

      // Two legitimate identical rows: same day, amount and description.
      const row = { date: '2025-01-15', amount: -2.5, description: 'Coffee' };
      const result = await service.createMany(
        [{ ...row }, { ...row }] as any,
        true,
        [],
        'profile-1',
      );

      expect(result.newCount).toBe(2);
      const inserted = prismaMock.transaction.createMany.mock.calls[0][0].data;
      expect(inserted).toHaveLength(2);
      expect(inserted[0].externalId).toBeTruthy();
      expect(inserted[1].externalId).toBe(`${inserted[0].externalId}#2`);
    });

    it('should let account-based rules see the account during import', async () => {
      const account = { id: 'acc-1', name: 'Main', profileId: 'profile-1' };
      prismaMock.account.findMany.mockResolvedValue([account]);
      prismaMock.transaction.findMany.mockResolvedValue([]);
      prismaMock.transaction.createMany.mockResolvedValue({ count: 1 });
      rulesServiceMock.evaluateTransaction.mockResolvedValue(null);

      await service.createMany(
        [
          {
            date: '2025-01-15',
            amount: -50,
            description: 'Test',
            accountId: 'acc-1',
          },
        ] as any,
        true,
        [],
        'profile-1',
      );

      expect(rulesServiceMock.evaluateTransaction).toHaveBeenCalledWith(
        expect.objectContaining({ accountId: 'acc-1', account }),
        'profile-1',
      );
    });
  });

  // ============================================
  // findAll() Tests
  // ============================================
  describe('findAll', () => {
    it('should filter by month and year', async () => {
      prismaMock.transaction.findMany.mockResolvedValue([]);

      await service.findAll({ month: 1, year: 2025 }, 'profile-1');

      // Boundaries are UTC midnight so a transaction stored as
      // 2025-01-01T00:00:00Z is January in every server time zone.
      expect(prismaMock.transaction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            date: {
              gte: new Date('2025-01-01T00:00:00.000Z'),
              lt: new Date('2025-02-01T00:00:00.000Z'),
            },
          }),
        }),
      );
    });

    it('should treat a custom range as inclusive UTC calendar days', async () => {
      prismaMock.transaction.findMany.mockResolvedValue([]);

      await service.findAll(
        {
          filterMode: DateFilterMode.CUSTOM,
          startDate: '2025-03-01',
          endDate: '2025-03-31',
        },
        'profile-1',
      );

      expect(prismaMock.transaction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            date: {
              gte: new Date('2025-03-01T00:00:00.000Z'),
              lt: new Date('2025-04-01T00:00:00.000Z'),
            },
          }),
        }),
      );
    });
  });

  // ============================================
  // findOne() Tests
  // ============================================
  describe('findOne', () => {
    it('should return transaction by id', async () => {
      const tx = createMockTransaction({ id: 'tx-1' });
      prismaMock.transaction.findFirst.mockResolvedValue(tx);

      const result = await service.findOne('tx-1', 'profile-1');

      expect(result.id).toBe('tx-1');
    });

    it('should throw NotFoundException for non-existent transaction', async () => {
      prismaMock.transaction.findFirst.mockResolvedValue(null);

      await expect(
        service.findOne('non-existent', 'profile-1'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // ============================================
  // remove() Tests
  // ============================================
  describe('remove', () => {
    it('should delete a normal transaction', async () => {
      const tx = createMockTransaction({ id: 'tx-1', isTransfer: false });
      prismaMock.transaction.findFirst.mockResolvedValue(tx);
      prismaMock.transaction.delete.mockResolvedValue(tx);

      const result = await service.remove('tx-1', 'profile-1');

      expect(result).toEqual({ success: true });
      expect(prismaMock.transaction.delete).toHaveBeenCalledWith({
        where: { id: 'tx-1' },
      });
    });

    it('should delete both legs when removing a transfer', async () => {
      const tx = createMockTransaction({
        id: 'tx-1',
        isTransfer: true,
        transferId: 'transfer-123',
      });
      prismaMock.transaction.findFirst.mockResolvedValue(tx);
      prismaMock.transaction.deleteMany.mockResolvedValue({ count: 2 });

      const result = await service.remove('tx-1', 'profile-1');

      expect(result).toEqual({ success: true, deletedTransfers: true });
      expect(prismaMock.transaction.deleteMany).toHaveBeenCalledWith({
        where: { transferId: 'transfer-123', profileId: 'profile-1' },
      });
    });
  });

  // ============================================
  // Transfer Tests
  // ============================================
  describe('createTransfer', () => {
    it('should throw error if fromAccountId and toAccountId are identical', async () => {
      await expect(
        service.createTransfer(
          {
            fromAccountId: 'acc-1',
            toAccountId: 'acc-1',
            amount: 100,
            date: '2026-09-09',
          },
          'profile-1',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('should create both legs of a transfer atomically', async () => {
      const fromAcc = createMockAccount({ id: 'acc-1', name: 'Checking' });
      const toAcc = createMockAccount({ id: 'acc-2', name: 'Savings' });
      prismaMock.account.findFirst
        .mockResolvedValueOnce(fromAcc)
        .mockResolvedValueOnce(toAcc);

      const txFrom = createMockTransaction({
        id: 'tx-from',
        amount: new Decimal(-100),
        isTransfer: true,
        transferAccountId: 'acc-2',
      });
      const txTo = createMockTransaction({
        id: 'tx-to',
        amount: new Decimal(100),
        isTransfer: true,
        transferAccountId: 'acc-1',
      });

      prismaMock.transaction.create
        .mockResolvedValueOnce(txFrom)
        .mockResolvedValueOnce(txTo);

      const result = await service.createTransfer(
        {
          fromAccountId: 'acc-1',
          toAccountId: 'acc-2',
          amount: 100,
          date: '2026-09-09',
        },
        'profile-1',
      );

      expect(result.fromTransaction).toBeDefined();
      expect(result.toTransaction).toBeDefined();
      expect(prismaMock.transaction.create).toHaveBeenCalledTimes(2);
    });
  });

  describe('linkAsTransfer', () => {
    it('should link two existing transactions into a transfer pair', async () => {
      const txA = createMockTransaction({
        id: 'tx-a',
        accountId: 'acc-1',
        amount: new Decimal(-150),
      });
      const txB = createMockTransaction({
        id: 'tx-b',
        accountId: 'acc-2',
        amount: new Decimal(150),
      });

      prismaMock.transaction.findFirst
        .mockResolvedValueOnce(txA)
        .mockResolvedValueOnce(txB);

      prismaMock.transaction.update
        .mockResolvedValueOnce({
          ...txA,
          isTransfer: true,
          transferAccountId: 'acc-2',
        })
        .mockResolvedValueOnce({
          ...txB,
          isTransfer: true,
          transferAccountId: 'acc-1',
        });

      const result = await service.linkAsTransfer(
        { transactionAId: 'tx-a', transactionBId: 'tx-b' },
        'profile-1',
      );

      expect(result.success).toBe(true);
      expect(result.transferId).toBeDefined();
      expect(prismaMock.transaction.update).toHaveBeenCalledTimes(2);
    });

    it('should reject legs whose amounts are not equal and opposite', async () => {
      prismaMock.transaction.findFirst
        .mockResolvedValueOnce(
          createMockTransaction({
            id: 'tx-a',
            accountId: 'acc-1',
            amount: new Decimal(-100),
          }),
        )
        .mockResolvedValueOnce(
          createMockTransaction({
            id: 'tx-b',
            accountId: 'acc-2',
            amount: new Decimal(50),
          }),
        );

      await expect(
        service.linkAsTransfer(
          { transactionAId: 'tx-a', transactionBId: 'tx-b' },
          'profile-1',
        ),
      ).rejects.toThrow(BadRequestException);
      expect(prismaMock.transaction.update).not.toHaveBeenCalled();
    });

    it('should reject a leg that is already part of a transfer', async () => {
      prismaMock.transaction.findFirst
        .mockResolvedValueOnce(
          createMockTransaction({
            id: 'tx-a',
            accountId: 'acc-1',
            amount: new Decimal(-100),
            isTransfer: true,
            transferId: 'old-transfer',
          }),
        )
        .mockResolvedValueOnce(
          createMockTransaction({
            id: 'tx-b',
            accountId: 'acc-2',
            amount: new Decimal(100),
          }),
        );

      await expect(
        service.linkAsTransfer(
          { transactionAId: 'tx-a', transactionBId: 'tx-b' },
          'profile-1',
        ),
      ).rejects.toThrow(BadRequestException);
      expect(prismaMock.transaction.update).not.toHaveBeenCalled();
    });
  });

  describe('a payment booked into an investment', () => {
    const payment = {
      ...createMockTransaction({ id: 'tx-a', amount: new Decimal(-100) }),
      isTransfer: true,
      transferId: null,
      investmentId: 'fund',
    };
    const written = () => prismaMock.transaction.update.mock.calls[0][0].data;

    beforeEach(() => {
      prismaMock.transaction.findFirst.mockResolvedValue(payment as any);
      prismaMock.transaction.update.mockResolvedValue(payment as any);
    });

    it('cannot be moved to another investment through an edit', async () => {
      await service.update('tx-a', 'profile-1', {
        notes: 'x',
        investmentId: 'someone-elses',
        assetId: 'someone-elses',
        assetLeftOut: true,
      } as any);
      expect(written()).toEqual({ notes: 'x' });
    });

    it('leaves the investment once it is no transfer any more', async () => {
      await service.update('tx-a', 'profile-1', { isTransfer: false } as any);
      expect(written()).toEqual({
        isTransfer: false,
        investment: { disconnect: true },
      });
    });
  });

  describe('a payment on a loan', () => {
    const payment = (over: object = {}) =>
      ({
        ...createMockTransaction({ id: 'tx-a', amount: new Decimal(-700) }),
        accountId: 'acc-1',
        isTransfer: false,
        transferId: null,
        loanId: 'loan',
        debtPart: new Decimal(-500),
        splits: [],
        ...over,
      }) as any;
    const written = () => prismaMock.transaction.update.mock.calls[0][0].data;

    beforeEach(() => {
      prismaMock.transaction.findFirst.mockResolvedValue(payment());
      prismaMock.transaction.update.mockResolvedValue(payment());
    });

    it('has its interest worked out again when it is edited or deleted', async () => {
      await service.update('tx-a', 'profile-1', {
        amount: -720,
        loanId: 'someone-elses',
        debtPart: -1,
      } as any);
      expect(written()).toEqual({ amount: -720 });
      expect(loansMock.settle).toHaveBeenCalledWith('loan');
      loansMock.settle.mockClear();
      await service.remove('tx-a', 'profile-1');
      expect(loansMock.settle).toHaveBeenCalledWith('loan');
    });

    it('that only paid off debt leaves the loan once it is spending again', async () => {
      prismaMock.transaction.findFirst.mockResolvedValue(
        payment({ isTransfer: true }),
      );
      await service.update('tx-a', 'profile-1', { isTransfer: false } as any);
      expect(written()).toEqual({
        isTransfer: false,
        loan: { disconnect: true },
        debtPart: null,
        earlyRepayment: null,
      });
    });

    it('is not split, nor made one leg of a transfer', async () => {
      const partOfALoan = /belongs to a loan/;
      await expect(
        service.createSplits('tx-a', { splits: [] }, 'profile-1'),
      ).rejects.toThrow(partOfALoan);
      prismaMock.transaction.findFirst
        .mockResolvedValueOnce(payment())
        .mockResolvedValueOnce(
          payment({ id: 'tx-b', accountId: 'acc-2', loanId: null }),
        );
      await expect(
        service.linkAsTransfer(
          { transactionAId: 'tx-a', transactionBId: 'tx-b' },
          'profile-1',
        ),
      ).rejects.toThrow(partOfALoan);
    });

    it('cannot be claimed when it is typed in', async () => {
      prismaMock.transaction.create.mockResolvedValue(payment());
      await service.create(
        { amount: -1, isTransfer: true, loanId: 'x', debtPart: -1 } as any,
        'profile-1',
      );
      const { data } = prismaMock.transaction.create.mock.calls[0][0];
      expect(data).not.toHaveProperty('loanId');
      expect(data).not.toHaveProperty('debtPart');
    });
  });

  describe('update on a transfer leg', () => {
    const leg = createMockTransaction({
      id: 'tx-a',
      accountId: 'acc-1',
      amount: new Decimal(-100),
      isTransfer: true,
      transferId: 'transfer-1',
      transferAccountId: 'acc-2',
    });
    const partner = createMockTransaction({
      id: 'tx-b',
      accountId: 'acc-2',
      amount: new Decimal(100),
      isTransfer: true,
      transferId: 'transfer-1',
      transferAccountId: 'acc-1',
    });

    it('should reject moving a leg onto its partner account', async () => {
      prismaMock.transaction.findFirst
        .mockResolvedValueOnce(leg)
        .mockResolvedValueOnce(partner);

      await expect(
        service.update('tx-a', 'profile-1', { accountId: 'acc-2' } as any),
      ).rejects.toThrow(BadRequestException);
      expect(prismaMock.transaction.update).not.toHaveBeenCalled();
    });

    it('should point the partner at the new account when a leg moves', async () => {
      prismaMock.transaction.findFirst
        .mockResolvedValueOnce(leg)
        .mockResolvedValueOnce(partner);
      prismaMock.transaction.update
        .mockResolvedValueOnce({ ...leg, accountId: 'acc-3' })
        .mockResolvedValueOnce({ ...partner, transferAccountId: 'acc-3' });

      await service.update('tx-a', 'profile-1', { accountId: 'acc-3' } as any);

      expect(prismaMock.transaction.update).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          where: { id: 'tx-b' },
          data: expect.objectContaining({
            transferAccount: { connect: { id: 'acc-3' } },
          }),
        }),
      );
    });
  });

  describe('findTransferMatches', () => {
    it('should identify matching opposite transactions within 3 days', async () => {
      const txA = createMockTransaction({
        id: 'tx-1',
        accountId: 'acc-1',
        amount: new Decimal(-200),
        date: new Date('2026-09-05'),
        isTransfer: false,
      });
      const txB = createMockTransaction({
        id: 'tx-2',
        accountId: 'acc-2',
        amount: new Decimal(200),
        date: new Date('2026-09-06'),
        isTransfer: false,
      });

      prismaMock.transaction.findMany.mockResolvedValue([txA, txB]);
      prismaMock.account.findMany.mockResolvedValue([]);

      const matches = await service.findTransferMatches('profile-1');

      expect(matches).toHaveLength(1);
      expect(matches[0].source.id).toBe('tx-1');
      expect(matches[0].target.id).toBe('tx-2');
      expect(matches[0].confidence).toBeGreaterThan(70);
      expect(matches[0].ibanConfirmed).toBe(false);
    });

    describe('with IBANs from bank sync', () => {
      const IBAN_1 = 'ES9121000418450200051332';
      const IBAN_2 = 'ES7620770024003102575766';
      const OUTSIDE = 'DE89370400440532013000';

      beforeEach(() => {
        // acc-1 and acc-2 are linked to bank accounts with known IBANs.
        prismaMock.account.findMany.mockResolvedValue([
          {
            id: 'acc-1',
            bankAccountUid: 'uid-1',
            bankConnection: {
              accountsJson: JSON.stringify([
                { uid: 'uid-1', account_id: { iban: IBAN_1 } },
              ]),
            },
          },
          {
            id: 'acc-2',
            bankAccountUid: 'uid-2',
            bankConnection: {
              accountsJson: JSON.stringify([
                {
                  uid: 'uid-2',
                  account_id: { iban: 'ES76 2077 0024 0031 0257 5766' },
                },
              ]),
            },
          },
        ]);
      });

      const leg = (over: any) =>
        createMockTransaction({ isTransfer: false, ...over } as any);

      it('confirms a pair whose IBAN names the other account, five days apart', async () => {
        prismaMock.transaction.findMany.mockResolvedValue([
          leg({
            id: 'in',
            accountId: 'acc-2',
            amount: new Decimal(500),
            date: new Date('2026-09-10'),
          }),
          leg({
            id: 'out',
            accountId: 'acc-1',
            amount: new Decimal(-500),
            date: new Date('2026-09-05'),
            counterpartyIban: IBAN_2,
          }),
        ]);

        const matches = await service.findTransferMatches('profile-1');

        expect(matches).toHaveLength(1);
        expect(matches[0]).toMatchObject({
          confidence: 100,
          ibanConfirmed: true,
        });
        expect(matches[0].source.id).toBe('out');
      });

      it('rules out a same-day pair when the money went to someone else', async () => {
        prismaMock.transaction.findMany.mockResolvedValue([
          leg({
            id: 'out',
            accountId: 'acc-1',
            amount: new Decimal(-50),
            date: new Date('2026-09-05'),
            counterpartyIban: OUTSIDE,
          }),
          leg({
            id: 'in',
            accountId: 'acc-2',
            amount: new Decimal(50),
            date: new Date('2026-09-05'),
          }),
        ]);

        expect(await service.findTransferMatches('profile-1')).toHaveLength(0);
      });

      it('prefers the IBAN-confirmed leg over a closer guess', async () => {
        prismaMock.transaction.findMany.mockResolvedValue([
          leg({
            id: 'out',
            accountId: 'acc-1',
            amount: new Decimal(-80),
            date: new Date('2026-09-05'),
            counterpartyIban: IBAN_2,
          }),
          leg({
            id: 'guess',
            accountId: 'acc-3',
            amount: new Decimal(80),
            date: new Date('2026-09-05'),
          }),
          leg({
            id: 'real',
            accountId: 'acc-2',
            amount: new Decimal(80),
            date: new Date('2026-09-07'),
            counterpartyIban: IBAN_1,
          }),
        ]);

        const matches = await service.findTransferMatches('profile-1');

        expect(matches).toHaveLength(1);
        expect(matches[0].target.id).toBe('real');
        expect(matches[0].ibanConfirmed).toBe(true);
      });
    });
  });
});
