import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { BadRequestException, NotFoundException } from '@nestjs/common';

// Mock PrismaService before importing BackupService
jest.mock('../prisma/prisma.service', () => ({
  PrismaService: jest.fn().mockImplementation(() => ({
    $connect: jest.fn(),
    $disconnect: jest.fn(),
    $executeRawUnsafe: jest.fn(),
    $queryRawUnsafe: jest.fn(),
  })),
}));

// Mock fs module
jest.mock('fs', () => ({
  createReadStream: jest.fn(),
  createWriteStream: jest.fn(),
  promises: {
    mkdir: jest.fn().mockResolvedValue(undefined),
    readdir: jest.fn(),
    readFile: jest.fn(),
    writeFile: jest.fn(),
    copyFile: jest.fn(),
    unlink: jest.fn(),
    stat: jest.fn(),
    rm: jest.fn(),
    open: jest.fn(),
  },
}));

import { BackupService } from './backup.service';
import { PrismaService } from '../prisma/prisma.service';
import { CashService } from '../cash/cash.service';
import { LoansService } from '../loans/loans.service';

// Create a mock PrismaService instance
const createPrismaMock = () => ({
  $connect: jest.fn(),
  $disconnect: jest.fn(),
  $executeRawUnsafe: jest.fn(),
  $queryRawUnsafe: jest.fn(),
});

// Mock archiver
jest.mock('archiver', () => {
  return jest.fn().mockReturnValue({
    pipe: jest.fn(),
    file: jest.fn(),
    finalize: jest.fn().mockResolvedValue(undefined),
    pointer: jest.fn().mockReturnValue(1000),
    on: jest.fn(),
  });
});

// Mock tar
jest.mock('tar', () => ({
  extract: jest.fn().mockResolvedValue(undefined),
}));

// Mock stream/promises
jest.mock('stream/promises', () => ({
  pipeline: jest.fn().mockResolvedValue(undefined),
}));

import { promises as fs } from 'fs';
import * as path from 'path';
import { pipeline } from 'stream/promises';
// @ts-expect-error - tar package has incomplete type definitions
import * as tar from 'tar';

const loansMock = { settleAll: jest.fn() };
const cashMock = { settleAll: jest.fn() };

const PROFILE = 'aaaaaaaa-0000-0000-0000-000000000001';
const OTHER = 'aaaaaaaa-0000-0000-0000-000000000002';

describe('BackupService', () => {
  let service: BackupService;
  let prismaMock: ReturnType<typeof createPrismaMock>;
  let configServiceMock: { get: jest.Mock };

  beforeEach(async () => {
    jest.clearAllMocks();
    prismaMock = createPrismaMock();
    configServiceMock = {
      get: jest.fn((key: string, defaultValue?: string) => {
        if (key === 'BACKUP_DIR') return '/test/backups';
        if (key === 'BACKUP_ENCRYPTION_KEY') return undefined;
        return defaultValue;
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BackupService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: ConfigService, useValue: configServiceMock },
        { provide: LoansService, useValue: loansMock },
        { provide: CashService, useValue: cashMock },
      ],
    }).compile();

    service = module.get<BackupService>(BackupService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  // ============================================
  // deriveKey() Tests
  // ============================================
  describe('deriveKey', () => {
    it('should derive a 32-byte key from password and salt', () => {
      const password = 'test-password';
      const salt = Buffer.from('0123456789abcdef0123456789abcdef', 'hex');

      const result = (service as any).deriveKey(password, salt);

      expect(result).toBeInstanceOf(Buffer);
      expect(result.length).toBe(32);
    });

    it('should produce different keys for different salts', () => {
      const password = 'test-password';
      const salt1 = Buffer.from('0123456789abcdef0123456789abcdef', 'hex');
      const salt2 = Buffer.from('fedcba9876543210fedcba9876543210', 'hex');

      const key1 = (service as any).deriveKey(password, salt1);
      const key2 = (service as any).deriveKey(password, salt2);

      expect(key1).not.toEqual(key2);
    });

    it('should produce same key for same password and salt', () => {
      const password = 'test-password';
      const salt = Buffer.from('0123456789abcdef0123456789abcdef', 'hex');

      const key1 = (service as any).deriveKey(password, salt);
      const key2 = (service as any).deriveKey(password, salt);

      expect(key1).toEqual(key2);
    });
  });

  // ============================================
  // listBackups() Tests
  // ============================================
  describe('listBackups', () => {
    it('should return backup files sorted by name descending', async () => {
      (fs.readdir as jest.Mock).mockResolvedValue([
        `backup_2025-01-01_${PROFILE}.tar`,
        `backup_2025-01-02_${PROFILE}.tar`,
        `backup_2025-01-03_${PROFILE}.tar.enc`,
        'metadata_2025-01-01.json', // Should be filtered out
        'other_file.txt', // Should be filtered out
      ]);

      const result = await service.listBackups(PROFILE);

      expect(result).toEqual([
        `backup_2025-01-03_${PROFILE}.tar.enc`,
        `backup_2025-01-02_${PROFILE}.tar`,
        `backup_2025-01-01_${PROFILE}.tar`,
      ]);
    });

    it("leaves out other profiles' backups and ones that name no profile", async () => {
      (fs.readdir as jest.Mock).mockResolvedValue([
        `backup_2025-01-01_${OTHER}.tar`,
        'backup_2025-01-02.tar',
        'backup_2025-01-03.tar.enc',
      ]);

      expect(await service.listBackups(PROFILE)).toEqual([]);
    });

    it('puts them in order by day, whoever made them', async () => {
      (fs.readdir as jest.Mock).mockResolvedValue([
        `auto_2026-12-27T06-00-00-000Z_${PROFILE}.tar`,
        `backup_2026-12-26T06-00-00-000Z_${PROFILE}.tar`,
        `auto_2026-12-28T06-00-00-000Z_${PROFILE}.tar.enc`,
        `auto_2026-12-28T06-00-00-000Z_${OTHER}.tar`,
        `other_2026-12-28T06-00-00-000Z_${PROFILE}.tar`,
      ]);
      expect(
        (await service.listBackups(PROFILE)).map((f) => f.slice(0, 17)),
      ).toEqual([
        'auto_2026-12-28T0',
        'auto_2026-12-27T0',
        'backup_2026-12-26',
      ]);
    });

    it('should return empty array when no backups exist', async () => {
      (fs.readdir as jest.Mock).mockResolvedValue([]);

      const result = await service.listBackups(PROFILE);

      expect(result).toEqual([]);
    });

    it('should filter out non-backup files', async () => {
      (fs.readdir as jest.Mock).mockResolvedValue([
        'metadata_2025-01-01.json',
        'db_dump_2025-01-01.sql',
        'random_file.tar',
        'backup_readme.txt',
      ]);

      const result = await service.listBackups(PROFILE);

      expect(result).toEqual([]);
    });
  });

  // ============================================
  // getBackupFileStream() Tests
  // ============================================
  describe('getBackupFileStream', () => {
    it('should return a read stream without pre-checking file existence', async () => {
      // The service does not stat the file; createReadStream is lazy and
      // any missing-file error surfaces on the stream itself.
      const mockStream = { pipe: jest.fn() };
      const createReadStreamMock = jest.requireMock('fs').createReadStream;
      createReadStreamMock.mockReturnValue(mockStream);

      const [stream, mimeType] = await service.getBackupFileStream(
        `backup_x_${PROFILE}.tar`,
        PROFILE,
      );

      expect(stream).toBe(mockStream);
      expect(mimeType).toBe('application/octet-stream');
      expect(createReadStreamMock).toHaveBeenCalledWith(
        path.join('/test/backups', `backup_x_${PROFILE}.tar`),
      );
    });

    // ============================================
    // Path Traversal Protection Tests
    // ============================================
    describe('path traversal protection', () => {
      it('should reject filenames with path traversal sequences (..)', async () => {
        await expect(
          service.getBackupFileStream('../../../etc/passwd', PROFILE),
        ).rejects.toThrow(BadRequestException);
        await expect(
          service.getBackupFileStream('../../../etc/passwd', PROFILE),
        ).rejects.toThrow('Invalid filename.');
      });

      it('should reject filenames with forward slashes', async () => {
        await expect(
          service.getBackupFileStream('path/to/file.tar', PROFILE),
        ).rejects.toThrow(BadRequestException);
        await expect(
          service.getBackupFileStream('path/to/file.tar', PROFILE),
        ).rejects.toThrow('Invalid filename.');
      });

      it('should reject filenames with backslashes', async () => {
        await expect(
          service.getBackupFileStream('path\\to\\file.tar', PROFILE),
        ).rejects.toThrow(BadRequestException);
        await expect(
          service.getBackupFileStream('path\\to\\file.tar', PROFILE),
        ).rejects.toThrow('Invalid filename.');
      });

      it('should reject filenames with invalid characters', async () => {
        await expect(
          service.getBackupFileStream('file<script>.tar', PROFILE),
        ).rejects.toThrow(BadRequestException);
        await expect(
          service.getBackupFileStream('file<script>.tar', PROFILE),
        ).rejects.toThrow('Invalid filename.');
      });

      it('should reject filenames with invalid extensions', async () => {
        await expect(
          service.getBackupFileStream('backup.sql', PROFILE),
        ).rejects.toThrow(BadRequestException);
        await expect(
          service.getBackupFileStream('backup.sql', PROFILE),
        ).rejects.toThrow('Invalid filename.');
      });

      it('should reject filenames trying to escape with encoded sequences', async () => {
        await expect(
          service.getBackupFileStream('..%2F..%2Fetc%2Fpasswd.tar', PROFILE),
        ).rejects.toThrow(BadRequestException);
      });

      it('should accept valid .tar filenames', async () => {
        (fs.stat as jest.Mock).mockResolvedValue({ isFile: () => true });
        const mockStream = { pipe: jest.fn() };
        const createReadStreamMock = jest.requireMock('fs').createReadStream;
        createReadStreamMock.mockReturnValue(mockStream);

        const [stream, mimeType] = await service.getBackupFileStream(
          `backup_2025-01-01_${PROFILE}.tar`,
          PROFILE,
        );

        expect(stream).toBe(mockStream);
        expect(mimeType).toBe('application/octet-stream');
      });

      it('should accept valid .tar.enc filenames', async () => {
        (fs.stat as jest.Mock).mockResolvedValue({ isFile: () => true });
        const mockStream = { pipe: jest.fn() };
        const createReadStreamMock = jest.requireMock('fs').createReadStream;
        createReadStreamMock.mockReturnValue(mockStream);

        const [stream, mimeType] = await service.getBackupFileStream(
          `backup_2025-01-01_${PROFILE}.tar.enc`,
          PROFILE,
        );

        expect(stream).toBe(mockStream);
        expect(mimeType).toBe('application/octet-stream');
      });
    });
  });

  describe('ownership', () => {
    it("refuses another profile's backup, and one that names no profile", async () => {
      await expect(
        service.getBackupFileStream(`backup_2025-01-01_${OTHER}.tar`, PROFILE),
      ).rejects.toThrow(NotFoundException);
      await expect(
        service.getBackupFileStream('backup_2025-01-01.tar', PROFILE),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // ============================================
  // Settings in a backup
  // ============================================
  describe('settings', () => {
    const own = (key: string) => `profile_${PROFILE}:${key}`;

    it('exports only what belongs to the profile, without its prefix', () => {
      const exported = (service as any).exportSettings(
        [
          { key: own('goals_total_savings'), value: '500' },
          { key: `profile_${OTHER}:goals_total_savings`, value: '9' },
          { key: 'balance_verified_account_acc1', value: '10' },
          { key: 'balance_verified_account_foreign', value: '11' },
          { key: 'enable_banking_key', value: 'secret' },
          {
            key: `enable_banking_key_profile_${PROFILE}`,
            value: 'secret',
          },
          { key: 'currency', value: 'EUR' },
        ],
        new Set(['acc1']),
        PROFILE,
      );

      expect(exported).toEqual([
        { key: 'goals_total_savings', value: '500' },
        { key: 'balance_verified_account_acc1', value: '10' },
      ]);
    });

    it('restores nothing but the figures a backup is meant to hold', async () => {
      const setting = { deleteMany: jest.fn(), upsert: jest.fn() };
      // Every other table: accept anything.
      const tx = new Proxy(
        { setting },
        {
          get: (target: any, name: string) =>
            target[name] ??
            (target[name] = {
              deleteMany: jest.fn(),
              updateMany: jest.fn(),
              createMany: jest.fn(),
            }),
        },
      );
      (prismaMock as any).$transaction = jest.fn((fn: any) => fn(tx));

      await service.importProfileData(
        {
          version: 2,
          accounts: [{ id: 'acc1' }],
          settings: [
            { key: 'goals_total_savings', value: '500' },
            { key: 'starting_balance_all_2026-12', value: '1234' },
            { key: 'balance_verified_account_acc1', value: '10' },
            { key: 'balance_verified_account_foreign', value: '11' },
            { key: `pin_reset_profile_${OTHER}`, value: '1' },
            { key: `pin_length_profile_${PROFILE}`, value: '4' },
            { key: `profile_${OTHER}:goals_total_savings`, value: '0' },
            { key: 'enable_banking_app_id', value: 'x' },
            { key: 'currency', value: 'USD' },
          ],
        },
        PROFILE,
      );

      expect(setting.upsert.mock.calls.map(([args]) => args.where.key)).toEqual(
        [
          own('goals_total_savings'),
          own('starting_balance_all_2026-12'),
          'balance_verified_account_acc1',
        ],
      );
      expect(setting.deleteMany).toHaveBeenCalledWith({
        where: { key: { startsWith: `profile_${PROFILE}:` } },
      });
    });
  });

  it('restores what points to another only after it', async () => {
    const order: string[] = [];
    const created: Record<string, unknown> = {};
    const tx = new Proxy({} as any, {
      get: (target, name: string) =>
        (target[name] ??= {
          deleteMany: jest.fn(),
          updateMany: jest.fn(),
          upsert: jest.fn(),
          create: jest.fn(() => order.push(name)),
          createMany: jest.fn(({ data }: any) => {
            created[name] = data;
            order.push(name);
          }),
        }),
    });
    (prismaMock as any).$transaction = jest.fn((fn: any) => fn(tx));
    const reading = { id: 'o', assetId: 'a', day: '2026-01-01', km: 9 };
    const comparison = { id: 'k', assetId: 'a', choicesJson: '{}' };
    await service.importProfileData(
      {
        version: 2,
        assets: [
          { id: 'a', values: [], readings: [reading], comparison },
          { id: 'b', values: [], readings: [], comparison: null },
        ],
        categories: [{ id: 'c', assetId: 'a' }],
        transactions: [{ id: 't', assetId: 'a' }],
        savingsGoals: [{ id: 'g', loanId: 'l', recurringId: 'r' }],
        loans: [{ id: 'l', changes: [] }],
        recurringPayments: [{ id: 'r' }],
      },
      PROFILE,
    );
    const after = (name: string, other: string) => {
      expect(order).toContain(other);
      expect(order.indexOf(name)).toBeGreaterThan(order.indexOf(other));
    };
    after('savingsGoal', 'loan');
    after('savingsGoal', 'recurringPayment');
    for (const name of [
      'category',
      'recurringPayment',
      'loan',
      'transaction',
      'odometerReading',
      'carComparison',
    ]) {
      after(name, 'asset');
    }
    expect(created.odometerReading).toEqual([reading]);
    expect(created.carComparison).toEqual([comparison]);
    expect(created.asset).toEqual([
      { id: 'a', profileId: PROFILE },
      { id: 'b', profileId: PROFILE },
    ]);
  });

  it('restores wallets once the accounts and categories are there', async () => {
    const order: string[] = [];
    const calls: Record<string, any[]> = {};
    const tx = new Proxy({} as any, {
      get: (target, name: string) => {
        const note = (method: string) =>
          jest.fn((args: any) => {
            order.push(`${name}.${method}`);
            (calls[`${name}.${method}`] ??= []).push(args);
          });
        return (target[name] ??= {
          deleteMany: jest.fn(),
          updateMany: jest.fn(),
          upsert: jest.fn(),
          create: note('create'),
          createMany: note('createMany'),
          update: note('update'),
        });
      },
    });
    (prismaMock as any).$transaction = jest.fn((fn: any) => fn(tx));
    const count = { id: 'n', accountId: 'w', day: '2026-12-01', amount: 20 };
    await service.importProfileData(
      {
        version: 2,
        accounts: [
          { id: 'bank', walletId: 'w', initialBalance: 0 },
          { id: 'w', isWallet: true, cashCategoryId: 'c', initialBalance: 0 },
          { id: 'old', initialBalance: 0 },
        ],
        categories: [{ id: 'c' }],
        cashCounts: [count],
        payees: [{ id: 'n1', name: 'Sol', profileId: 'x', categoryId: 'c' }],
      },
      PROFILE,
    );
    expect(
      calls['account.createMany'][0].data.map((a: any) => [
        a.walletId,
        a.cashCategoryId,
      ]),
    ).toEqual([
      [null, null],
      [null, null],
      [null, null],
    ]);
    expect(calls['account.update']).toEqual([
      {
        where: { id: 'bank' },
        data: { walletId: 'w', cashCategoryId: undefined },
      },
      {
        where: { id: 'w' },
        data: { walletId: undefined, cashCategoryId: 'c' },
      },
    ]);
    expect(order.indexOf('account.update')).toBeGreaterThan(
      order.findIndex((o) => o.startsWith('category.create')),
    );
    expect(calls['cashCount.createMany']).toEqual([{ data: [count] }]);
    // Names point to a category too
    expect(calls['payee.createMany']).toEqual([
      {
        data: [{ id: 'n1', name: 'Sol', profileId: PROFILE, categoryId: 'c' }],
      },
    ]);
    expect(order.findIndex((o) => o === 'payee.createMany')).toBeGreaterThan(
      order.findIndex((o) => o.startsWith('category.create')),
    );
  });

  // ============================================
  // restoreBackup() Tests
  // ============================================
  describe('restoreBackup', () => {
    it('should throw BadRequestException when confirmOverwrite is false', async () => {
      await expect(
        service.restoreBackup('/path/to/backup.tar', false, 'profile-1'),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.restoreBackup('/path/to/backup.tar', false, 'profile-1'),
      ).rejects.toThrow('Confirmation to overwrite existing data is required.');
    });

    it('should throw BadRequestException for encrypted backup without key', async () => {
      // Setup: file operations
      (fs.mkdir as jest.Mock).mockResolvedValue(undefined);
      (fs.stat as jest.Mock).mockImplementation((filePath) => {
        if (filePath.includes('restore_temp')) return Promise.resolve(null);
        return Promise.resolve({ isFile: () => true });
      });
      (fs.rm as jest.Mock).mockResolvedValue(undefined);

      await expect(
        service.restoreBackup('/path/to/backup.tar.enc', true, 'profile-1'),
      ).rejects.toThrow('Decryption key required.');
    });

    it('should say that the password is wrong when decryption fails', async () => {
      const read = jest.fn((header: Buffer) => {
        header[0] = 0x02;
        return Promise.resolve();
      });
      (fs.open as jest.Mock).mockResolvedValue({ read, close: jest.fn() });
      (pipeline as jest.Mock).mockRejectedValueOnce(new Error('bad decrypt'));

      const restore = service.restoreBackup(
        '/path/to/backup.tar.enc',
        true,
        'profile-1',
        'wrong',
      );

      await expect(restore).rejects.toThrow(BadRequestException);
      await expect(restore).rejects.toThrow('The password is wrong');
      expect(tar.extract).not.toHaveBeenCalled();
    });

    it('should work out the loans again, an older backup may have them wrong', async () => {
      (fs.stat as jest.Mock).mockResolvedValue({ isFile: () => true });
      (fs.readFile as jest.Mock).mockResolvedValue('{"version":2}');
      const importData = jest
        .spyOn(service, 'importProfileData')
        .mockResolvedValue(undefined as never);

      await service.restoreBackup('/path/to/backup.tar', true, 'profile-1');

      expect(importData).toHaveBeenCalledWith({ version: 2 }, 'profile-1');
      expect(loansMock.settleAll).toHaveBeenCalledWith('profile-1');
      expect(cashMock.settleAll).toHaveBeenCalledWith('profile-1');
    });

    it('should say so when the file is not a backup', async () => {
      (tar.extract as jest.Mock).mockRejectedValueOnce(
        new Error('TAR_BAD_ARCHIVE'),
      );

      const restore = service.restoreBackup('/photo.jpg', true, 'profile-1');

      await expect(restore).rejects.toThrow(BadRequestException);
      await expect(restore).rejects.toThrow('not a PriPerFin backup');
    });
  });

  // ============================================
  // Constructor Tests
  // ============================================
  describe('constructor', () => {
    it('should use default backup directory if not configured', async () => {
      const customConfigMock = {
        get: jest.fn((key: string, defaultValue?: string) => {
          if (key === 'BACKUP_DIR') return defaultValue; // Use default
          return undefined;
        }),
      };

      const module: TestingModule = await Test.createTestingModule({
        providers: [
          BackupService,
          { provide: PrismaService, useValue: prismaMock },
          { provide: ConfigService, useValue: customConfigMock },
          { provide: LoansService, useValue: loansMock },
          { provide: CashService, useValue: cashMock },
        ],
      }).compile();

      const serviceWithDefaults = module.get<BackupService>(BackupService);
      expect(serviceWithDefaults).toBeDefined();
    });

    it('should throw error for invalid encryption key length', async () => {
      const invalidKeyConfigMock = {
        get: jest.fn((key: string, defaultValue?: string) => {
          if (key === 'BACKUP_DIR') return '/test/backups';
          if (key === 'BACKUP_ENCRYPTION_KEY') return 'short-key'; // Invalid: not 32 chars
          return defaultValue;
        }),
      };

      await expect(
        Test.createTestingModule({
          providers: [
            BackupService,
            { provide: PrismaService, useValue: prismaMock },
            { provide: ConfigService, useValue: invalidKeyConfigMock },
            { provide: LoansService, useValue: loansMock },
            { provide: CashService, useValue: cashMock },
          ],
        }).compile(),
      ).rejects.toThrow('Invalid backup encryption key length');
    });

    it('should accept valid 32-character encryption key', async () => {
      const validKeyConfigMock = {
        get: jest.fn((key: string, defaultValue?: string) => {
          if (key === 'BACKUP_DIR') return '/test/backups';
          if (key === 'BACKUP_ENCRYPTION_KEY')
            return '12345678901234567890123456789012'; // 32 chars
          return defaultValue;
        }),
      };

      const module = await Test.createTestingModule({
        providers: [
          BackupService,
          { provide: PrismaService, useValue: prismaMock },
          { provide: ConfigService, useValue: validKeyConfigMock },
          { provide: LoansService, useValue: loansMock },
          { provide: CashService, useValue: cashMock },
        ],
      }).compile();

      const serviceWithKey = module.get<BackupService>(BackupService);
      expect(serviceWithKey).toBeDefined();
    });
  });
});
