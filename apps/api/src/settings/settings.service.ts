import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  profileSettingKey,
  profileSettingPrefix,
  settingScope,
} from './setting-keys';

@Injectable()
export class SettingsService implements OnModuleInit {
  private readonly logger = new Logger(SettingsService.name);

  constructor(private prisma: PrismaService) {}

  /** Runs before the server accepts requests. */
  async onModuleInit() {
    await this.splitSharedFigures();
  }

  /**
   * Up to v1.33 the savings pot, the all-accounts starting balances and the
   * all-accounts bank balance were stored once for the whole installation, so
   * every profile saw and changed the same figure. Gives each profile its own
   * copy, which leaves what everyone sees unchanged, and drops the shared one.
   */
  private async splitSharedFigures() {
    const shared = (await this.prisma.setting.findMany()).filter(
      (s) => settingScope(s.key).kind === 'profile',
    );
    if (!shared.length) return;
    const profiles = await this.prisma.profile.findMany({
      select: { id: true },
    });
    await this.prisma.$transaction(async (tx) => {
      for (const { key, value } of shared) {
        for (const profile of profiles) {
          const own = profileSettingKey(profile.id, key);
          await tx.setting.upsert({
            where: { key: own },
            update: {}, // a value the profile already set for itself wins
            create: { key: own, value },
          });
        }
        await tx.setting.delete({ where: { key } });
      }
    });
    this.logger.log(
      `Gave ${profiles.length} profile(s) their own copy of ${shared.length} shared figure(s)`,
    );
  }

  /** Everything `profileId` may see, under the names the app uses. */
  async findAll(profileId: string) {
    const [settings, accounts] = await Promise.all([
      this.prisma.setting.findMany(),
      this.prisma.account.findMany({
        where: { profileId },
        select: { id: true },
      }),
    ]);
    const accountIds = new Set(accounts.map((a) => a.id));
    const prefix = profileSettingPrefix(profileId);
    const visible: Array<{ key: string; value: string }> = [];
    for (const { key, value } of settings) {
      if (key.startsWith(prefix)) {
        visible.push({ key: key.slice(prefix.length), value });
        continue;
      }
      const scope = settingScope(key);
      if (
        scope.kind === 'shared' ||
        (scope.kind === 'account' && accountIds.has(scope.accountId))
      ) {
        visible.push({ key, value });
      }
    }
    return visible;
  }

  async findOne(key: string, profileId: string) {
    const stored = await this.storedKey(key, profileId);
    if (!stored) return null;
    const setting = await this.prisma.setting.findUnique({
      where: { key: stored },
    });
    return setting?.value || null;
  }

  async update(key: string, value: string, profileId: string) {
    const stored = await this.storedKey(key, profileId);
    if (!stored) {
      throw new BadRequestException(`"${key}" is not a setting you can change`);
    }
    await this.prisma.setting.upsert({
      where: { key: stored },
      update: { value },
      create: { key: stored, value },
    });
    return { key, value };
  }

  /** The table key behind `key` for this profile; null when it has no access. */
  private async storedKey(
    key: string,
    profileId: string,
  ): Promise<string | null> {
    const scope = settingScope(key);
    switch (scope.kind) {
      case 'shared':
        return key;
      case 'profile':
        return profileSettingKey(profileId, key);
      case 'account': {
        const own = await this.prisma.account.findFirst({
          where: { id: scope.accountId, profileId },
          select: { id: true },
        });
        return own ? key : null;
      }
      default:
        return null;
    }
  }
}
