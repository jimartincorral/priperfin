import {
  Injectable,
  Logger,
  BadRequestException,
  UnauthorizedException,
  ConflictException,
  NotFoundException,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { autoBackupKey } from '../backup/auto-backup.service';
import { PrismaService } from '../prisma/prisma.service';
import { ownBankCredentialKeys } from '../bank-sync/bank-credentials.service';
import { profileSettingPrefix } from '../settings/setting-keys';
import * as bcrypt from 'bcrypt';
import { randomBytes, randomUUID } from 'crypto';
import { CreateProfileDto } from './dtos/create-profile.dto';
import { LoginDto } from './dtos/login.dto';
import { ChangePinDto } from './dtos/change-pin.dto';

/**
 * Names the profile whose PIN to reset at startup. Set by run.sh from the
 * add-on's `reset_pin_profile` option, or directly in a standalone container.
 */
export const RESET_PIN_ENV = 'PRIPERFIN_RESET_PIN_PROFILE';

/** The last RESET_PIN_ENV value applied, so a value left set applies once. */
const RESET_PIN_ENV_APPLIED_KEY = 'pin_reset_env_applied';

@Injectable()
export class AuthService implements OnApplicationBootstrap {
  private readonly logger = new Logger(AuthService.name);
  private readonly SESSION_DURATION_DAYS = 7;
  private readonly BCRYPT_ROUNDS = 12;
  private readonly LAST_USED_WRITE_INTERVAL_MS = 60 * 60 * 1000;

  constructor(private prisma: PrismaService) {}

  private getPinLengthSettingKey(profileId: string) {
    return `pin_length_profile_${profileId}`;
  }

  /** Present while a profile waits to choose a new PIN at the login screen. */
  private getPinResetSettingKey(profileId: string) {
    return `pin_reset_profile_${profileId}`;
  }

  /** Maps a Home Assistant user id (from Ingress) to the profile to pre-select. */
  private getHaUserSettingKey(haUserId: string) {
    return `ha_user_profile_${haUserId}`;
  }

  /** The profile name mapped to a Home Assistant user, or null. */
  async getHaUserMapping(haUserId: string): Promise<{
    profileId: string;
    profileName: string;
  } | null> {
    const setting = await this.prisma.setting.findUnique({
      where: { key: this.getHaUserSettingKey(haUserId) },
    });
    if (!setting?.value) return null;
    const profile = await this.prisma.profile.findUnique({
      where: { id: setting.value },
      select: { id: true, name: true },
    });
    if (!profile) return null;
    return { profileId: profile.id, profileName: profile.name };
  }

  async linkHaUser(haUserId: string, profileId: string) {
    await this.prisma.setting.upsert({
      where: { key: this.getHaUserSettingKey(haUserId) },
      update: { value: profileId },
      create: { key: this.getHaUserSettingKey(haUserId), value: profileId },
    });
    this.logger.log(
      `Home Assistant user ${haUserId} linked to profile ${profileId}`,
    );
  }

  async unlinkHaUser(haUserId: string) {
    await this.prisma.setting
      .delete({ where: { key: this.getHaUserSettingKey(haUserId) } })
      .catch(() => null);
  }

  async createProfile(dto: CreateProfileDto) {
    this.logger.log(`Creating profile: ${dto.name}`);

    // Validate PIN
    this.validatePin(dto.pin);

    // Check if profile name already exists
    const existing = await this.prisma.profile.findUnique({
      where: { name: dto.name },
    });

    if (existing) {
      throw new ConflictException('Profile with this name already exists');
    }

    // Hash PIN
    const pinHash = await bcrypt.hash(dto.pin, this.BCRYPT_ROUNDS);

    // Create profile
    const profile = await this.prisma.profile.create({
      data: {
        name: dto.name,
        pinHash,
      },
    });

    await this.prisma.setting.upsert({
      where: { key: this.getPinLengthSettingKey(profile.id) },
      update: { value: dto.pin.length.toString() },
      create: {
        key: this.getPinLengthSettingKey(profile.id),
        value: dto.pin.length.toString(),
      },
    });

    this.logger.log(`Profile created: ${profile.id}`);

    return {
      id: profile.id,
      name: profile.name,
      createdAt: profile.createdAt,
    };
  }

  async login(dto: LoginDto, ipAddress?: string, userAgent?: string) {
    this.logger.log(`Login attempt for profile: ${dto.name}`);

    // Find profile
    const profile = await this.prisma.profile.findUnique({
      where: { name: dto.name },
    });

    if (!profile) {
      this.logger.warn(`Login failed: Profile not found - ${dto.name}`);
      throw new UnauthorizedException('Invalid profile name or PIN');
    }

    // Verify PIN
    const isPinValid = await bcrypt.compare(dto.pin, profile.pinHash);

    if (!isPinValid) {
      this.logger.warn(`Login failed: Invalid PIN for profile ${dto.name}`);
      throw new UnauthorizedException('Invalid profile name or PIN');
    }

    // Unreachable in practice (the PIN was replaced by a random one), but
    // never let a pending reset coexist with a working PIN.
    if (await this.isPinResetPending(profile.id)) {
      throw new UnauthorizedException('Invalid profile name or PIN');
    }

    await this.rememberPinLength(profile.id, dto.pin.length);

    return this.startSession(profile, ipAddress, userAgent);
  }

  private async rememberPinLength(profileId: string, length: number) {
    await this.prisma.setting.upsert({
      where: { key: this.getPinLengthSettingKey(profileId) },
      update: { value: length.toString() },
      create: {
        key: this.getPinLengthSettingKey(profileId),
        value: length.toString(),
      },
    });
  }

  private async startSession(
    profile: { id: string; name: string },
    ipAddress?: string,
    userAgent?: string,
  ) {
    // Generate session token
    const token = randomUUID();
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + this.SESSION_DURATION_DAYS);

    // Create session
    const session = await this.prisma.session.create({
      data: {
        profileId: profile.id,
        token,
        expiresAt,
        ipAddress: ipAddress || null,
        userAgent: userAgent || null,
      },
    });

    this.logger.log(
      `Login successful for profile ${profile.name}, session expires: ${expiresAt.toISOString()}`,
    );

    return {
      token: session.token,
      expiresAt: session.expiresAt.toISOString(),
      profile: {
        id: profile.id,
        name: profile.name,
      },
    };
  }

  async validateSession(token: string) {
    const session = await this.prisma.session.findUnique({
      where: { token },
      include: { profile: true },
    });

    if (!session) {
      return null;
    }

    // Check if expired
    if (session.expiresAt < new Date()) {
      this.logger.log(`Session expired: ${session.id}`);
      // Clean up expired session
      await this.prisma.session.delete({ where: { id: session.id } });
      return null;
    }

    // Not on every request: a screen makes a dozen at once, and a write each
    // time would make the answers PrismaService keeps be worked out again
    if (
      Date.now() - session.lastUsedAt.getTime() >
      this.LAST_USED_WRITE_INTERVAL_MS
    ) {
      await this.prisma.session.update({
        where: { id: session.id },
        data: { lastUsedAt: new Date() },
      });
    }

    return session.profile;
  }

  async logout(token: string) {
    this.logger.log(`Logging out session: ${token.substring(0, 8)}...`);

    await this.prisma.session.delete({
      where: { token },
    });

    this.logger.log('Logout successful');
  }

  async changePin(profileId: string, dto: ChangePinDto) {
    this.logger.log(`Change PIN request for profile: ${profileId}`);

    // Get profile
    const profile = await this.prisma.profile.findUnique({
      where: { id: profileId },
    });

    if (!profile) {
      throw new BadRequestException('Profile not found');
    }

    // Verify old PIN
    const isOldPinValid = await bcrypt.compare(dto.oldPin, profile.pinHash);

    if (!isOldPinValid) {
      this.logger.warn(`Change PIN failed: Invalid old PIN for ${profileId}`);
      throw new UnauthorizedException('Current PIN is incorrect');
    }

    // Validate new PIN
    this.validatePin(dto.newPin);

    // Hash new PIN
    const newPinHash = await bcrypt.hash(dto.newPin, this.BCRYPT_ROUNDS);

    // Update profile
    await this.prisma.profile.update({
      where: { id: profileId },
      data: { pinHash: newPinHash },
    });

    await this.prisma.setting.upsert({
      where: { key: this.getPinLengthSettingKey(profileId) },
      update: { value: dto.newPin.length.toString() },
      create: {
        key: this.getPinLengthSettingKey(profileId),
        value: dto.newPin.length.toString(),
      },
    });

    // Invalidate all sessions for this profile (force re-login)
    const deletedSessions = await this.prisma.session.deleteMany({
      where: { profileId },
    });

    this.logger.log(
      `PIN changed successfully for ${profileId}, invalidated ${deletedSessions.count} sessions`,
    );
  }

  async hasProfiles(): Promise<boolean> {
    const count = await this.prisma.profile.count();
    return count > 0;
  }

  async getAllProfiles() {
    const profiles = await this.prisma.profile.findMany({
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });

    const settings = await this.prisma.setting.findMany({
      where: {
        key: {
          startsWith: 'pin_length_profile_',
        },
      },
    });
    const pendingResets = new Set(
      (
        await this.prisma.setting.findMany({
          where: { key: { startsWith: 'pin_reset_profile_' } },
        })
      ).map((setting) => setting.key.replace('pin_reset_profile_', '')),
    );

    const pinLengthByProfileId = new Map<string, number>();
    settings.forEach((setting) => {
      const profileId = setting.key.replace('pin_length_profile_', '');
      const parsedLength = parseInt(setting.value, 10);
      if (
        !Number.isNaN(parsedLength) &&
        parsedLength >= 4 &&
        parsedLength <= 6
      ) {
        pinLengthByProfileId.set(profileId, parsedLength);
      }
    });

    return profiles.map((profile) => ({
      ...profile,
      pinLength: pinLengthByProfileId.get(profile.id) ?? 6,
      pinResetRequired: pendingResets.has(profile.id),
    }));
  }

  async deleteProfile(profileId: string, dto: { pin: string }) {
    this.logger.log(`Delete profile request for: ${profileId}`);

    // Get profile
    const profile = await this.prisma.profile.findUnique({
      where: { id: profileId },
    });

    if (!profile) {
      throw new BadRequestException('Profile not found');
    }

    // Verify PIN for safety
    const isPinValid = await bcrypt.compare(dto.pin, profile.pinHash);

    if (!isPinValid) {
      this.logger.warn(`Delete profile failed: Invalid PIN for ${profileId}`);
      throw new UnauthorizedException('PIN is incorrect');
    }

    // Check if this is the last profile
    const profileCount = await this.prisma.profile.count();
    if (profileCount <= 1) {
      throw new BadRequestException(
        'Cannot delete the last profile. Use "Delete All Data" instead.',
      );
    }

    // Delete profile (Prisma CASCADE will delete all related data)
    await this.prisma.profile.delete({
      where: { id: profileId },
    });

    await this.prisma.setting.deleteMany({
      where: {
        key: {
          in: [
            this.getPinLengthSettingKey(profileId),
            this.getPinResetSettingKey(profileId),
            ...ownBankCredentialKeys(profileId),
          ],
        },
      },
    });
    // Home Assistant bookkeeping for this profile: user mappings and the
    // last-import marker read by the integration.
    await this.prisma.setting.deleteMany({
      where: {
        OR: [
          { key: { startsWith: 'ha_user_profile_' }, value: profileId },
          { key: `ha_last_import_profile_${profileId}` },
          { key: autoBackupKey(profileId) },
          // Its own savings pot and starting balances.
          { key: { startsWith: profileSettingPrefix(profileId) } },
        ],
      },
    });

    this.logger.log(`Profile deleted successfully: ${profileId}`);
  }

  // ---- Forgotten PIN ----
  //
  // There is no way to recover a PIN (only its bcrypt hash is stored), and a
  // 4-6 digit PIN must not be resettable from the login screen alone. So a
  // reset is started by whoever controls the server: the add-on option, the
  // container's environment, or the desktop app's menu. The profile's next
  // visitor at the login screen then chooses the new PIN. Data, API tokens
  // and Home Assistant mappings are kept.

  private async isPinResetPending(profileId: string): Promise<boolean> {
    const setting = await this.prisma.setting.findUnique({
      where: { key: this.getPinResetSettingKey(profileId) },
    });
    return !!setting;
  }

  /** Exact name first, then ignoring case and surrounding spaces. */
  private async findProfileByLooseName(name: string) {
    const exact = await this.prisma.profile.findUnique({ where: { name } });
    if (exact) return exact;
    const wanted = name.trim().toLowerCase();
    const profiles = await this.prisma.profile.findMany();
    const matches = profiles.filter(
      (p) => p.name.trim().toLowerCase() === wanted,
    );
    return matches.length === 1 ? matches[0] : null;
  }

  /**
   * Starts a PIN reset: the old PIN stops working, every session of the
   * profile ends, and the login screen asks for a new PIN.
   */
  async requirePinReset(profileName: string) {
    const profile = await this.findProfileByLooseName(profileName);
    if (!profile) {
      throw new NotFoundException(`No profile named "${profileName}"`);
    }

    // Replace the hash with one nobody knows the input of, rather than leave
    // something bcrypt.compare could choke on.
    const pinHash = await bcrypt.hash(
      randomBytes(32).toString('hex'),
      this.BCRYPT_ROUNDS,
    );
    await this.prisma.profile.update({
      where: { id: profile.id },
      data: { pinHash },
    });
    await this.prisma.setting.upsert({
      where: { key: this.getPinResetSettingKey(profile.id) },
      update: { value: new Date().toISOString() },
      create: {
        key: this.getPinResetSettingKey(profile.id),
        value: new Date().toISOString(),
      },
    });
    const ended = await this.prisma.session.deleteMany({
      where: { profileId: profile.id },
    });

    this.logger.warn(
      `PIN reset started for profile ${profile.name}; ended ${ended.count} sessions. The next sign-in chooses a new PIN.`,
    );
    return { id: profile.id, name: profile.name };
  }

  /** Sets the new PIN of a profile with a reset pending, and signs it in. */
  async completePinReset(
    name: string,
    newPin: string,
    ipAddress?: string,
    userAgent?: string,
  ) {
    const profile = await this.prisma.profile.findUnique({ where: { name } });
    if (!profile || !(await this.isPinResetPending(profile.id))) {
      throw new BadRequestException('This profile has no PIN reset pending');
    }

    this.validatePin(newPin);
    const pinHash = await bcrypt.hash(newPin, this.BCRYPT_ROUNDS);
    await this.prisma.profile.update({
      where: { id: profile.id },
      data: { pinHash },
    });
    await this.prisma.setting.delete({
      where: { key: this.getPinResetSettingKey(profile.id) },
    });
    await this.rememberPinLength(profile.id, newPin.length);
    await this.prisma.session.deleteMany({ where: { profileId: profile.id } });

    this.logger.log(`New PIN chosen for profile ${profile.name}`);
    return this.startSession(profile, ipAddress, userAgent);
  }

  /**
   * Applies RESET_PIN_ENV at startup. A value applies once: while it stays
   * set, later restarts leave the new PIN alone. Clearing the variable
   * forgets it, so the same profile can be reset again later. Never fails
   * startup.
   */
  async onApplicationBootstrap() {
    const wanted = (process.env[RESET_PIN_ENV] || '').trim();
    try {
      if (!wanted) {
        await this.prisma.setting.deleteMany({
          where: { key: RESET_PIN_ENV_APPLIED_KEY },
        });
        return;
      }

      const applied = await this.prisma.setting.findUnique({
        where: { key: RESET_PIN_ENV_APPLIED_KEY },
      });
      if (applied?.value === wanted) {
        this.logger.warn(
          `${RESET_PIN_ENV} is still set to "${wanted}", which was already applied; ignoring it. Remove it to be able to reset that profile again.`,
        );
        return;
      }

      await this.requirePinReset(wanted);
      await this.prisma.setting.upsert({
        where: { key: RESET_PIN_ENV_APPLIED_KEY },
        update: { value: wanted },
        create: { key: RESET_PIN_ENV_APPLIED_KEY, value: wanted },
      });
    } catch (err) {
      const names = await this.prisma.profile
        .findMany({ select: { name: true } })
        .then((ps) => ps.map((p) => `"${p.name}"`).join(', '))
        .catch(() => '');
      this.logger.error(
        `Could not reset the PIN of "${wanted}": ${err instanceof Error ? err.message : String(err)}. Profiles: ${names || 'none'}`,
      );
    }
  }

  private validatePin(pin: string) {
    // Length check
    if (pin.length < 4 || pin.length > 6) {
      throw new BadRequestException('PIN must be 4-6 digits');
    }

    // Numeric only
    if (!/^\d+$/.test(pin)) {
      throw new BadRequestException('PIN must contain only digits');
    }

    // No repeating digits (1111, 2222, etc.)
    if (/^(\d)\1+$/.test(pin)) {
      throw new BadRequestException('PIN cannot be all the same digit');
    }

    // No sequential patterns (1234, 4321, etc.)
    const sequential = [
      '0123',
      '1234',
      '2345',
      '3456',
      '4567',
      '5678',
      '6789',
      '9876',
      '8765',
      '7654',
      '6543',
      '5432',
      '4321',
      '3210',
    ];
    if (sequential.some((seq) => pin.includes(seq))) {
      throw new BadRequestException('PIN cannot contain sequential digits');
    }

    // No common PINs
    const commonPins = [
      '0000',
      '1111',
      '2222',
      '3333',
      '4444',
      '5555',
      '6666',
      '7777',
      '8888',
      '9999',
      '1234',
      '4321',
    ];
    if (commonPins.includes(pin)) {
      throw new BadRequestException(
        'PIN is too common, please choose a different one',
      );
    }
  }
}
