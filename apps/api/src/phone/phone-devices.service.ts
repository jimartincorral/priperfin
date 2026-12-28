import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { fingerprint, isSecret, newSecret } from './phone-pairing';
import { ConnectedPhone } from './phone-request';

const LAST_USED_WRITE_INTERVAL_MS = 5 * 60 * 1000;
/** How long someone may take to open the app they added to their home screen. */
const INSTALL_CODE_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

/** The connected phones and their keys. */
@Injectable()
export class PhoneDevicesService {
  private readonly logger = new Logger(PhoneDevicesService.name);

  constructor(private readonly prisma: PrismaService) {}

  list(profileId: string) {
    return this.prisma.phoneDevice.findMany({
      where: { profileId },
      select: { id: true, name: true, createdAt: true, lastUsedAt: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Connects a phone to a profile and returns its key. A phone that is already
   * connected keeps its place in the list instead of appearing twice.
   */
  async connect(profileId: string, name: string, already?: ConnectedPhone) {
    const key = newSecret();
    const data = {
      profileId,
      name,
      tokenHash: fingerprint(key),
      installHash: null,
      installUntil: null,
      lastUsedAt: new Date(),
    };
    if (already) {
      await this.prisma.phoneDevice.update({ where: { id: already.id }, data });
    } else {
      await this.prisma.phoneDevice.create({ data });
    }
    this.logger.log(`Phone "${name}" connected to profile ${profileId}`);
    return key;
  }

  /** The phone a key belongs to, or null when unknown or removed. */
  async validate(key: string): Promise<ConnectedPhone | null> {
    if (!isSecret(key)) return null;
    const device = await this.prisma.phoneDevice.findUnique({
      where: { tokenHash: fingerprint(key) },
      include: { profile: { select: { name: true } } },
    });
    if (!device) return null;

    const now = Date.now();
    if (now - device.lastUsedAt.getTime() > LAST_USED_WRITE_INTERVAL_MS) {
      // Bookkeeping only; never keep a phone out over it.
      await this.prisma.phoneDevice
        .updateMany({
          where: { id: device.id },
          data: { lastUsedAt: new Date(now) },
        })
        .catch(() => undefined);
    }
    return {
      id: device.id,
      profileId: device.profileId,
      profileName: device.profile.name,
    };
  }

  /** A single-use code for the app this iPhone is about to install. */
  async createInstallCode(deviceId: string) {
    const code = newSecret();
    await this.prisma.phoneDevice.update({
      where: { id: deviceId },
      data: {
        installHash: fingerprint(code),
        installUntil: new Date(Date.now() + INSTALL_CODE_LIFETIME_MS),
      },
    });
    return code;
  }

  /**
   * Hands the phone's place over to its installed app, which cannot read what
   * Safari has: the app gets a new key and Safari's stops working.
   */
  async takeOver(installCode: string): Promise<string | null> {
    if (!isSecret(installCode)) return null;
    const key = newSecret();
    const { count } = await this.prisma.phoneDevice.updateMany({
      where: {
        installHash: fingerprint(installCode),
        installUntil: { gt: new Date() },
      },
      data: {
        tokenHash: fingerprint(key),
        installHash: null,
        installUntil: null,
        lastUsedAt: new Date(),
      },
    });
    return count === 1 ? key : null;
  }

  async remove(profileId: string, id: string) {
    const { count } = await this.prisma.phoneDevice.deleteMany({
      where: { id, profileId },
    });
    if (count === 0) throw new NotFoundException('Phone not found');
    this.logger.log(`Phone removed from profile ${profileId}`);
  }
}
