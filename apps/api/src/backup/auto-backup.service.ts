import {
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { promises as fs } from 'fs';
import { PrismaService } from '../prisma/prisma.service';
import { BackupService } from './backup.service';
import { forLog } from '../log-error';

/** How many automatic backups are kept for each profile. */
export const KEPT = 14;
/** The server first starts, then backs up. */
const START_DELAY_MS = 60_000;

/** Only 'off' is ever stored. Outlives a reset and a restore. */
export const autoBackupKey = (profileId: string) =>
  `auto_backup_profile_${profileId}`;

/** auto_2026-12-28T06-00-00-123Z_<profile>.tar → when it was made. */
export function madeAt(filename: string): string | null {
  const parts =
    /^auto_(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z_/.exec(
      filename,
    );
  if (!parts) return null;
  const [, day, h, m, s, ms] = parts;
  return `${day}T${h}:${m}:${s}.${ms}Z`;
}

/**
 * One backup a day for each profile, keeping the last ones. Looks every hour
 * instead of at a fixed time, because the desktop app and many home servers
 * are not on all day. Never touches a backup someone made themselves.
 */
@Injectable()
export class AutoBackupService implements OnApplicationBootstrap {
  private readonly logger = new Logger(AutoBackupService.name);
  private running = false;

  constructor(
    private prisma: PrismaService,
    private backups: BackupService,
  ) {}

  onApplicationBootstrap() {
    setTimeout(() => void this.run(), START_DELAY_MS).unref();
  }

  @Cron(CronExpression.EVERY_HOUR)
  async run(now = new Date()) {
    if (this.running) return;
    this.running = true;
    try {
      const profiles = await this.prisma.profile.findMany({
        select: { id: true },
      });
      for (const { id } of profiles) {
        // One that cannot be backed up must not keep the others from it.
        await this.backUp(id, now).catch((error) =>
          this.logger.error(`Automatic backup failed: ${forLog(error)}`),
        );
      }
    } catch (error) {
      this.logger.error(`Automatic backups failed: ${forLog(error)}`);
    } finally {
      this.running = false;
    }
  }

  async get(profileId: string) {
    const files = await this.list(profileId);
    return {
      enabled: await this.isEnabled(profileId),
      kept: KEPT,
      backups: await Promise.all(
        files.map(async (filename) => ({
          filename,
          at: madeAt(filename)!,
          size: await fs.stat(this.backups.pathOf(filename)).then(
            (s) => s.size,
            () => null,
          ),
        })),
      ),
    };
  }

  /** Turned off, the ones there are stay. */
  async setEnabled(profileId: string, enabled: boolean) {
    const key = autoBackupKey(profileId);
    if (enabled) {
      await this.prisma.setting.deleteMany({ where: { key } });
      await this.backUp(profileId, new Date());
    } else {
      await this.prisma.setting.upsert({
        where: { key },
        create: { key, value: 'off' },
        update: { value: 'off' },
      });
    }
    return this.get(profileId);
  }

  async restore(profileId: string, filename: string) {
    // Taken from the list, so it cannot be a path or another profile's file.
    const known = (await this.list(profileId)).find((f) => f === filename);
    if (!known) throw new NotFoundException('Backup not found.');
    await this.backups.restoreBackup(
      this.backups.pathOf(known),
      true,
      profileId,
    );
  }

  private async isEnabled(profileId: string): Promise<boolean> {
    const setting = await this.prisma.setting.findUnique({
      where: { key: autoBackupKey(profileId) },
    });
    return setting?.value !== 'off';
  }

  /** The automatic ones, the newest first. */
  private async list(profileId: string): Promise<string[]> {
    return (await this.backups.listBackups(profileId)).filter(madeAt);
  }

  private async backUp(profileId: string, now: Date) {
    if (!(await this.isEnabled(profileId))) return;
    const today = now.toISOString().slice(0, 10);
    const [newest] = await this.list(profileId);
    if (newest && madeAt(newest)!.slice(0, 10) >= today) return;
    // Nothing to lose yet
    const [accounts, transactions] = await Promise.all([
      this.prisma.account.count({ where: { profileId } }),
      this.prisma.transaction.count({ where: { profileId } }),
    ]);
    if (accounts + transactions === 0) return;

    await this.backups.createBackup(profileId, undefined, 'auto');
    // Only once the new one is there
    for (const old of (await this.list(profileId)).slice(KEPT)) {
      await fs.unlink(this.backups.pathOf(old));
    }
  }
}
