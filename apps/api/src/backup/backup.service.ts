import {
  Injectable,
  Logger,
  InternalServerErrorException,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { CashService } from '../cash/cash.service';
import { LoansService } from '../loans/loans.service';
import {
  profileSettingKey,
  profileSettingPrefix,
  settingScope,
} from '../settings/setting-keys';
import {
  createReadStream,
  createWriteStream,
  ReadStream,
  promises as fs,
} from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import archiver from 'archiver';
// @ts-expect-error - tar package has incomplete type definitions
import * as tar from 'tar';
import { pipeline } from 'stream/promises';

@Injectable()
export class BackupService {
  private readonly logger = new Logger(BackupService.name);
  private readonly backupDir: string;
  private readonly encryptionKey: string | undefined;
  private readonly ivLength = 16; // AES standard IV length

  constructor(
    private prisma: PrismaService,
    private configService: ConfigService,
    private loans: LoansService,
    private cash: CashService,
  ) {
    this.backupDir = this.configService.get<string>(
      'BACKUP_DIR',
      '/app/backups',
    );
    this.encryptionKey = this.configService.get<string>(
      'BACKUP_ENCRYPTION_KEY',
    );

    this.logger.log(
      `[BackupService] Backup directory configured: ${this.backupDir}`,
    );
    this.logger.log(
      `[BackupService] Encryption key configured: ${!!this.encryptionKey}`,
    );

    if (!this.encryptionKey) {
      this.logger.warn(
        'BACKUP_ENCRYPTION_KEY is not set. Backups will NOT be encrypted.',
      );
    } else if (this.encryptionKey.length !== 32) {
      this.logger.error(
        'BACKUP_ENCRYPTION_KEY must be 32 characters long for AES-256 encryption.',
      );
      throw new InternalServerErrorException(
        'Invalid backup encryption key length.',
      );
    } else {
      this.validateEncryptionKeyStrength(this.encryptionKey);
    }

    // Ensure backup directory exists
    fs.mkdir(this.backupDir, { recursive: true }).catch((err) => {
      this.logger.error(
        `Failed to create backup directory ${this.backupDir}: ${err.message}`,
      );
      throw new InternalServerErrorException(
        'Failed to initialize backup directory.',
      );
    });
  }

  private validateEncryptionKeyStrength(key: string): void {
    const weakPatterns = [
      /^(.)\1+$/, // All same character
      /^(01)+$|^(10)+$/, // Repeating binary
      /^(12345|password|qwerty)/i, // Common passwords
    ];

    if (weakPatterns.some((pattern) => pattern.test(key))) {
      this.logger.warn(
        'Encryption key appears weak. Consider using a stronger, more random key.',
      );
    }
  }

  private deriveKey(password: string, salt: Buffer): Buffer {
    return crypto.pbkdf2Sync(password, salt, 100000, 32, 'sha256');
  }

  /**
   * The settings that travel in a profile's backup, under the names the app
   * uses (the per-profile prefix is left out, so the file can be restored
   * into any profile): its own figures and its accounts' bank balances.
   */
  private exportSettings(
    settings: Array<{ key: string; value: string }>,
    accountIds: Set<string>,
    profileId: string,
  ) {
    const prefix = profileSettingPrefix(profileId);
    return settings.flatMap(({ key, value }) => {
      if (key.startsWith(prefix)) {
        return [{ key: key.slice(prefix.length), value }];
      }
      const scope = settingScope(key);
      return scope.kind === 'account' && accountIds.has(scope.accountId)
        ? [{ key, value }]
        : [];
    });
  }

  /**
   * Where a setting from a backup file is stored, or null to leave it out.
   * The file is whatever was uploaded, so only the keys a backup is meant to
   * hold are accepted: never a PIN reset, bank credentials or another
   * profile's figures.
   */
  private importedSettingKey(
    key: unknown,
    accountIds: Set<string>,
    profileId: string,
  ): string | null {
    if (typeof key !== 'string') return null;
    const scope = settingScope(key);
    if (scope.kind === 'profile') return profileSettingKey(profileId, key);
    if (scope.kind === 'account' && accountIds.has(scope.accountId)) return key;
    return null;
  }

  async exportProfileData(profileId: string) {
    this.logger.log(`Exporting data for profile ${profileId}...`);
    const profile = await this.prisma.profile.findUnique({
      where: { id: profileId },
    });
    const categories = await this.prisma.category.findMany({
      where: { profileId },
      include: { budgetHistory: true },
    });
    const accounts = await this.prisma.account.findMany({
      where: { profileId },
    });
    const costObjects = await this.prisma.costObject.findMany({
      where: { profileId },
    });
    const transactions = await this.prisma.transaction.findMany({
      where: { profileId },
      include: { splits: true },
    });
    const rules = await this.prisma.categorizationRule.findMany({
      where: { profileId },
      include: { parts: true },
    });
    const payees = await this.prisma.payee.findMany({ where: { profileId } });
    const ruleSuggestions = await this.prisma.ruleSuggestion.findMany({
      where: { profileId },
    });
    const dismissedSuggestions = await this.prisma.dismissedSuggestion.findMany(
      { where: { profileId } },
    );
    const savingsGoals = await this.prisma.savingsGoal.findMany({
      where: { profileId },
    });
    const scenarios = await this.prisma.scenario.findMany({
      where: { profileId },
    });
    const recurringPayments = await this.prisma.recurringPayment.findMany({
      where: { profileId },
    });
    const accountBalances = await this.prisma.accountBalance.findMany({
      where: { account: { profileId } },
    });
    const monthlyBalances = await this.prisma.monthlyBalance.findMany({
      where: { account: { profileId } },
    });
    const bankBalances = await this.prisma.bankBalance.findMany({
      where: { account: { profileId } },
    });
    const cashCounts = await this.prisma.cashCount.findMany({
      where: { account: { profileId } },
    });
    const investments = await this.prisma.investment.findMany({
      where: { profileId },
      include: { values: true },
    });
    const assets = await this.prisma.asset.findMany({
      where: { profileId },
      include: { values: true, readings: true, comparison: true },
    });
    const loans = await this.prisma.loan.findMany({
      where: { profileId },
      include: { changes: true },
    });
    const accountIds = new Set(accounts.map((account) => account.id));
    const settings = await this.prisma.setting.findMany();
    const scopedSettings = this.exportSettings(settings, accountIds, profileId);

    return {
      version: 2,
      exportedAt: new Date().toISOString(),
      profile,
      categories,
      accounts,
      costObjects,
      transactions,
      rules,
      payees,
      ruleSuggestions,
      dismissedSuggestions,
      savingsGoals,
      scenarios,
      recurringPayments,
      accountBalances,
      monthlyBalances,
      bankBalances,
      cashCounts,
      investments,
      assets,
      loans,
      settings: scopedSettings,
    };
  }

  async importProfileData(data: any, targetProfileId: string) {
    this.logger.log(`Importing data into profile ${targetProfileId}...`);

    if (data.version !== 2) {
      this.logger.warn(
        `Importing legacy or unknown version (${data.version}). Attempting best effort.`,
      );
    }

    // Wrap in transaction to ensure atomicity
    await this.prisma.$transaction(
      async (tx) => {
        // 1. Clear existing data
        this.logger.log('Clearing existing profile data...');
        // Order matters for referential integrity
        await tx.transactionSplit.deleteMany({
          where: { parent: { profileId: targetProfileId } },
        });
        await tx.transaction.deleteMany({
          where: { profileId: targetProfileId },
        });
        await tx.savingsGoal.deleteMany({
          where: { profileId: targetProfileId },
        });
        await tx.scenario.deleteMany({
          where: { profileId: targetProfileId },
        });
        await tx.recurringPayment.deleteMany({
          where: { profileId: targetProfileId },
        });
        await tx.categorizationRule.deleteMany({
          where: { profileId: targetProfileId },
        });
        await tx.payee.deleteMany({ where: { profileId: targetProfileId } });
        await tx.ruleSuggestion.deleteMany({
          where: { profileId: targetProfileId },
        });
        await tx.dismissedSuggestion.deleteMany({
          where: { profileId: targetProfileId },
        });
        await tx.monthlyBalance.deleteMany({
          where: { account: { profileId: targetProfileId } },
        });
        await tx.accountBalance.deleteMany({
          where: { account: { profileId: targetProfileId } },
        });
        await tx.bankBalance.deleteMany({
          where: { account: { profileId: targetProfileId } },
        });
        await tx.investment.deleteMany({
          where: { profileId: targetProfileId },
        });
        await tx.loan.deleteMany({ where: { profileId: targetProfileId } });
        await tx.asset.deleteMany({ where: { profileId: targetProfileId } });
        await tx.costObject.deleteMany({
          where: { profileId: targetProfileId },
        });
        await tx.account.deleteMany({ where: { profileId: targetProfileId } });
        // Delete categories: children first, then parents.
        // Or simpler: set parentId=null then delete all.
        await tx.category.updateMany({
          where: { profileId: targetProfileId },
          data: { parentId: null },
        });
        await tx.category.deleteMany({ where: { profileId: targetProfileId } });

        // 2. Import new data
        this.logger.log('Creating new entities...');

        // Accounts
        if (data.accounts?.length) {
          await tx.account.createMany({
            data: data.accounts.map((a: any) => ({
              ...a,
              profileId: targetProfileId,
              initialBalance: a.initialBalance, // Decimal handling?
              // Set below: what these point to may not be there yet
              walletId: null,
              cashCategoryId: null,
            })),
          });
        }

        // CostObjects
        if (data.costObjects?.length) {
          await tx.costObject.createMany({
            data: data.costObjects.map((c: any) => ({
              ...c,
              profileId: targetProfileId,
            })),
          });
        }

        // Valuables (absent from backups made before v1.40), before what may
        // be a cost of one or paid for it
        if (data.assets?.length) {
          await tx.asset.createMany({
            data: data.assets.map(
              ({ values: _, readings: __, comparison: ___, ...a }: any) => ({
                ...a,
                profileId: targetProfileId,
              }),
            ),
          });
          const values = data.assets.flatMap((a: any) => a.values ?? []);
          if (values.length) await tx.assetValue.createMany({ data: values });
          // Absent from backups made before v1.46
          const readings = data.assets.flatMap((a: any) => a.readings ?? []);
          if (readings.length)
            await tx.odometerReading.createMany({ data: readings });
          // Absent from backups made before v1.47
          const comparisons = data.assets.flatMap(
            (a: any) => a.comparison ?? [],
          );
          if (comparisons.length)
            await tx.carComparison.createMany({ data: comparisons });
        }
        // Categories (Two pass: create then link)
        if (data.categories?.length) {
          // Pass 1: Create with parentId = null
          await tx.category.createMany({
            data: data.categories.map(({ budgetHistory: _, ...c }: any) => ({
              ...c,
              parentId: null, // Defer linking
              profileId: targetProfileId,
              budget: c.budget, // Decimal handling?
            })),
          });

          // Pass 2: Restore parent links
          for (const c of data.categories) {
            if (c.parentId) {
              await tx.category.update({
                where: { id: c.id },
                data: { parentId: c.parentId },
              });
            }
          }

          // Earlier budgets (absent from backups made before v1.35)
          const budgetHistory = data.categories.flatMap((c: any) =>
            (c.budgetHistory ?? []).map((h: any) => ({
              ...h,
              categoryId: c.id,
            })),
          );
          if (budgetHistory.length) {
            await tx.categoryBudgetHistory.createMany({ data: budgetHistory });
          }
        }

        // Rules
        if (data.rules?.length) {
          await tx.categorizationRule.createMany({
            data: data.rules.map(({ parts: _parts, ...r }: any) => ({
              ...r,
              profileId: targetProfileId,
            })),
          });
          // What they divide into (absent from backups made before v1.51)
          const ruleParts = data.rules.flatMap((r: any) => r.parts ?? []);
          if (ruleParts.length) {
            await tx.rulePart.createMany({ data: ruleParts });
          }
        }

        // Names for shops and people (absent from backups made before v1.50)
        if (data.payees?.length) {
          await tx.payee.createMany({
            data: data.payees.map((p: any) => ({
              ...p,
              profileId: targetProfileId,
            })),
          });
        }

        // Rule Suggestions
        if (data.ruleSuggestions?.length) {
          await tx.ruleSuggestion.createMany({
            data: data.ruleSuggestions.map((r: any) => ({
              ...r,
              profileId: targetProfileId,
              confidence: r.confidence,
            })),
          });
        }

        // Suggestions turned down (absent from backups made before v1.36)
        if (data.dismissedSuggestions?.length) {
          await tx.dismissedSuggestion.createMany({
            data: data.dismissedSuggestions.map((d: any) => ({
              ...d,
              profileId: targetProfileId,
            })),
          });
        }

        // Simulator scenarios (absent from backups made before they existed)
        if (data.scenarios?.length) {
          await tx.scenario.createMany({
            data: data.scenarios.map((s: any) => ({
              ...s,
              profileId: targetProfileId,
            })),
          });
        }

        // Recurring payments (absent from backups made before v1.34)
        if (data.recurringPayments?.length) {
          await tx.recurringPayment.createMany({
            data: data.recurringPayments.map((r: any) => ({
              ...r,
              profileId: targetProfileId,
            })),
          });
        }

        // Investments and what they were worth (absent from backups made
        // before v1.38); their payments below point to them
        if (data.investments?.length) {
          await tx.investment.createMany({
            data: data.investments.map(({ values: _, ...i }: any) => ({
              ...i,
              profileId: targetProfileId,
            })),
          });
          const values = data.investments.flatMap((i: any) => i.values ?? []);
          if (values.length)
            await tx.investmentValue.createMany({ data: values });
        }

        // Loans (absent from backups made before v1.40)
        if (data.loans?.length) {
          await tx.loan.createMany({
            data: data.loans.map(({ changes: _, ...l }: any) => ({
              ...l,
              profileId: targetProfileId,
            })),
          });
          const changes = data.loans.flatMap((l: any) => l.changes ?? []);
          if (changes.length) await tx.loanChange.createMany({ data: changes });
        }

        // Savings goals, after the loans and bills one may follow
        if (data.savingsGoals?.length) {
          await tx.savingsGoal.createMany({
            data: data.savingsGoals.map((s: any) => ({
              ...s,
              profileId: targetProfileId,
              targetAmount: s.targetAmount,
              savedAmount: s.savedAmount,
            })),
          });
        }

        // Transactions
        if (data.transactions?.length) {
          // Create transactions without splits first
          // Note: createMany cannot handle relation creation (splits) nested.
          // And we want to preserve IDs.
          // So we create transactions first, then splits.
          const txs = data.transactions.map((t: any) => {
            const { splits: _splits, ...txData } = t;
            return {
              ...txData,
              profileId: targetProfileId,
              amount: txData.amount,
            };
          });

          // Process in chunks to avoid variable limit
          const chunkSize = 500;
          for (let i = 0; i < txs.length; i += chunkSize) {
            await tx.transaction.createMany({
              data: txs.slice(i, i + chunkSize),
            });
          }

          // Restore splits
          const allSplits = data.transactions.flatMap((t: any) =>
            (t.splits || []).map((s: any) => ({
              ...s,
              parentId: t.id, // Ensure link
              amount: s.amount,
            })),
          );

          if (allSplits.length) {
            for (let i = 0; i < allSplits.length; i += chunkSize) {
              await tx.transactionSplit.createMany({
                data: allSplits.slice(i, i + chunkSize),
              });
            }
          }
        }

        // Account Balances
        if (data.accountBalances?.length) {
          await tx.accountBalance.createMany({
            data: data.accountBalances.map((b: any) => ({
              ...b,
              balance: b.balance,
            })),
          });
        }

        // Monthly Balances
        if (data.monthlyBalances?.length) {
          await tx.monthlyBalance.createMany({
            data: data.monthlyBalances.map((b: any) => ({
              ...b,
              balance: b.balance,
            })),
          });
        }

        // Wallets (absent from backups made before v1.48): the category their
        // cash is booked in, which accounts feed them, and what was counted
        for (const { id, walletId, cashCategoryId } of data.accounts ?? []) {
          if (!walletId && !cashCategoryId) continue;
          await tx.account.update({
            where: { id },
            data: { walletId, cashCategoryId },
          });
        }
        if (data.cashCounts?.length) {
          await tx.cashCount.createMany({ data: data.cashCounts });
        }

        // What the bank said on past days (missing from older backups)
        if (data.bankBalances?.length) {
          await tx.bankBalance.createMany({ data: data.bankBalances });
        }

        // Settings related to balances/reconciliation/goals
        if (Array.isArray(data.settings)) {
          // Restoring overwrites: a figure the backup does not have must not
          // survive from before it.
          await tx.setting.deleteMany({
            where: {
              key: { startsWith: profileSettingPrefix(targetProfileId) },
            },
          });
          const accountIds = new Set<string>(
            (data.accounts ?? []).map((a: any) => a.id),
          );
          for (const setting of data.settings) {
            const key = this.importedSettingKey(
              setting?.key,
              accountIds,
              targetProfileId,
            );
            if (!key) continue;
            const value = String(setting.value ?? '');
            await tx.setting.upsert({
              where: { key },
              update: { value },
              create: { key, value },
            });
          }
        }
      },
      {
        timeout: 60000, // Increase timeout for large imports
      },
    );

    this.logger.log('Profile data import completed.');
  }

  /** One made by itself is named `auto_`, so only those are ever cleaned up. */
  async createBackup(
    profileId: string,
    userEncryptionKey?: string,
    kind: 'backup' | 'auto' = 'backup',
  ): Promise<{ filename: string; filePath: string }> {
    this.logger.log(`Initiating backup process for profile ${profileId}...`);
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const exportFileName = `export.json`;
    // The name carries the profile, which is how listing and downloading know
    // whose backup it is. The working file does too, so two profiles backing
    // up at the same moment cannot end up in each other's archive.
    const exportFilePath = path.join(
      this.backupDir,
      `export_${profileId}_${timestamp}.json`,
    );
    const archiveFileName = `${kind}_${timestamp}_${profileId}.tar`;
    const archiveFilePath = path.join(this.backupDir, archiveFileName);
    const encryptedArchiveFileName = `${archiveFileName}.enc`;
    const encryptedArchiveFilePath = path.join(
      this.backupDir,
      encryptedArchiveFileName,
    );

    try {
      // 1. Export Data
      const data = await this.exportProfileData(profileId);
      await fs.writeFile(exportFilePath, JSON.stringify(data, null, 2));
      this.logger.log('Export JSON created.');

      // 2. Create archive
      this.logger.log(`Creating tar archive ${archiveFileName}...`);
      const output = createWriteStream(archiveFilePath);
      const archive = archiver('tar', { gzip: false });

      const closePromise = new Promise<void>((resolve, reject) => {
        output.on('close', resolve);
        output.on('error', reject);
      });

      archive.pipe(output);
      archive.file(exportFilePath, { name: exportFileName });
      await archive.finalize();
      await closePromise;

      // 3. Encrypt if needed
      const encryptionPassword = userEncryptionKey || this.encryptionKey;

      if (encryptionPassword) {
        this.logger.log(`Encrypting archive...`);
        const salt = crypto.randomBytes(32);
        const derivedKey = this.deriveKey(encryptionPassword, salt);
        const iv = crypto.randomBytes(this.ivLength);
        const cipher = crypto.createCipheriv('aes-256-cbc', derivedKey, iv);

        const input = createReadStream(archiveFilePath);
        const outputEnc = createWriteStream(encryptedArchiveFilePath);

        outputEnc.write(Buffer.from([0x02]));
        outputEnc.write(salt);
        outputEnc.write(iv);

        await pipeline(input, cipher, outputEnc);
        await fs.unlink(archiveFilePath);

        return {
          filename: encryptedArchiveFileName,
          filePath: encryptedArchiveFilePath,
        };
      } else {
        return { filename: archiveFileName, filePath: archiveFilePath };
      }
    } catch (error) {
      this.logger.error(`Backup failed: ${error.message}`, error.stack);
      // Half a backup looks like a whole one in the list
      await fs.unlink(archiveFilePath).catch(() => null);
      await fs.unlink(encryptedArchiveFilePath).catch(() => null);
      throw error;
    } finally {
      await fs.unlink(exportFilePath).catch(() => null);
    }
  }

  async restoreBackup(
    backupFilePath: string,
    confirmOverwrite: boolean,
    profileId: string,
    userDecryptionKey?: string,
  ): Promise<void> {
    if (!confirmOverwrite) {
      throw new BadRequestException(
        'Confirmation to overwrite existing data is required.',
      );
    }

    this.logger.log(`Initiating restore process...`);
    const tempRestoreDir = path.join(
      this.backupDir,
      `restore_temp_${Date.now()}`,
    );

    try {
      await fs.mkdir(tempRestoreDir, { recursive: true });
      let archivePath = backupFilePath;

      // 1. Decrypt if needed
      if (backupFilePath.endsWith('.enc')) {
        const password = userDecryptionKey || this.encryptionKey;
        if (!password)
          throw new BadRequestException('Decryption key required.');

        const decryptedPath = path.join(
          tempRestoreDir,
          path.basename(backupFilePath, '.enc'),
        );
        const handle = await fs.open(backupFilePath, 'r');
        try {
          const header = Buffer.alloc(1 + 32 + 16);
          await handle.read(header, 0, header.length, 0);

          let derivedKey, iv, start;
          if (header[0] === 0x02) {
            const salt = header.subarray(1, 33);
            iv = header.subarray(33, 49);
            derivedKey = this.deriveKey(password, salt);
            start = 49;
          } else {
            // Legacy/Old support not implemented for simplicity in this strict mode
            throw new BadRequestException('Unsupported encryption format.');
          }

          const decipher = crypto.createDecipheriv(
            'aes-256-cbc',
            derivedKey,
            iv,
          );
          const input = createReadStream(backupFilePath, { start });
          const output = createWriteStream(decryptedPath);
          await pipeline(input, decipher, output).catch((error) => {
            // A wrong password shows up as bad padding at the end of the file
            this.logger.warn(`Backup decryption failed: ${error.message}`);
            throw new BadRequestException(
              'Could not decrypt the backup. The password is wrong or the file is damaged.',
            );
          });
          archivePath = decryptedPath;
        } finally {
          await handle.close();
        }
      }

      // 2. Extract
      const exportFile = path.join(tempRestoreDir, 'export.json');
      let data: any;
      try {
        await tar.extract({ file: archivePath, cwd: tempRestoreDir });
        data = (await fs.stat(exportFile).catch(() => null))
          ? JSON.parse(await fs.readFile(exportFile, 'utf8'))
          : null;
      } catch (error) {
        this.logger.warn(`Backup could not be read: ${error.message}`);
        throw new BadRequestException(
          'This file is not a PriPerFin backup, or it is damaged.',
        );
      }
      if (!data) {
        throw new BadRequestException(
          'Invalid backup: export.json not found. Legacy backups not supported.',
        );
      }

      // 3. Import
      await this.importProfileData(data, profileId);
      await this.loans.settleAll(profileId);
      await this.cash.settleAll(profileId);
    } finally {
      await fs
        .rm(tempRestoreDir, { recursive: true, force: true })
        .catch(() => null);
    }
  }

  /**
   * Whether a file in the backup directory is this profile's. Backups made
   * before v1.34 do not name their profile, so they are nobody's here; they
   * stay in the directory and can still be restored by uploading them.
   */
  private isOwnBackup(filename: string, profileId: string): boolean {
    return (
      /^(backup|auto)_/.test(filename) &&
      (filename.endsWith(`_${profileId}.tar`) ||
        filename.endsWith(`_${profileId}.tar.enc`))
    );
  }

  async getBackupFileStream(
    filename: string,
    profileId: string,
  ): Promise<[ReadStream, string]> {
    // Basic validation
    if (
      !/^[a-zA-Z0-9_.-]+$/.test(filename) ||
      filename.includes('..') ||
      (!filename.endsWith('.tar') && !filename.endsWith('.tar.enc'))
    ) {
      throw new BadRequestException('Invalid filename.');
    }
    if (!this.isOwnBackup(filename, profileId)) {
      throw new NotFoundException('Backup not found.');
    }

    const filePath = path.join(this.backupDir, filename);
    // ... basic checks ...
    const fileStream = createReadStream(filePath);
    return [fileStream, 'application/octet-stream'];
  }

  /** The newest first, whoever made them. */
  async listBackups(profileId: string): Promise<string[]> {
    const madeAt = (f: string) => f.slice(f.indexOf('_') + 1);
    return (await fs.readdir(this.backupDir))
      .filter((f) => this.isOwnBackup(f, profileId))
      .sort((a, b) => madeAt(b).localeCompare(madeAt(a)));
  }

  pathOf(filename: string): string {
    return path.join(this.backupDir, filename);
  }
}
