import {
  ConflictException,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { existsSync } from 'fs';
import { createServer, RequestListener, Server } from 'http';
import { AddressInfo } from 'net';
import { PrismaService } from '../prisma/prisma.service';
import { PhoneDevicesService } from './phone-devices.service';
import { PhoneGate } from './phone-gate';
import { LinkStatus, PhoneLink } from './phone-link';
import { PhonePairing } from './phone-pairing';

/** Internal: see settings/setting-keys.ts. */
const ENABLED_KEY = 'phone_access_enabled';

/**
 * "Use on your phone". While it is on there is a second entrance to the
 * server, on this machine only and behind the gate, and the connection helper
 * that gives it an address on the internet. The entrance phones use is never
 * the one Home Assistant, Docker or the desktop app use.
 */
@Injectable()
export class PhoneAccessService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(PhoneAccessService.name);
  private readonly pairing = new PhonePairing();
  private entrance: Server | null = null;
  private link: PhoneLink | null = null;
  private status: LinkStatus = { state: 'off' };
  /** One change at a time: a second click must not open a second entrance. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly prisma: PrismaService,
    private readonly devices: PhoneDevicesService,
    private readonly adapterHost: HttpAdapterHost,
  ) {}

  async onApplicationBootstrap() {
    if (!this.isAvailable()) return;
    const setting = await this.prisma.setting.findUnique({
      where: { key: ENABLED_KEY },
    });
    if (setting?.value !== 'true') return;
    await this.inTurn(() => this.open()).catch((error: unknown) =>
      this.logger.error(`Could not open the phone entrance: ${String(error)}`),
    );
  }

  async onModuleDestroy() {
    await this.inTurn(() => this.close());
  }

  /** Installations without the helper, such as a source checkout, can't offer it. */
  isAvailable(): boolean {
    const { PRIPERFIN_PHONE_LINK_PATH, PRIPERFIN_PHONE_LINK_DIR } = process.env;
    return (
      !!PRIPERFIN_PHONE_LINK_PATH &&
      !!PRIPERFIN_PHONE_LINK_DIR &&
      existsSync(PRIPERFIN_PHONE_LINK_PATH)
    );
  }

  async getStatus(profileId: string) {
    return {
      available: this.isAvailable(),
      fromPhone: false,
      ...this.status,
      /** The screen showing a code learns from this that a phone used it. */
      codeWaiting: this.pairing.isWaiting(profileId),
      phones: await this.devices.list(profileId),
    };
  }

  /** Turns it on, or tries again after a problem. */
  async start() {
    if (!this.isAvailable()) {
      throw new ServiceUnavailableException(
        'Phone access is not available in this installation',
      );
    }
    await this.remember(true);
    await this.inTurn(async () => {
      if (this.status.state === 'error') await this.close();
      await this.open();
    });
  }

  /** Closes the address. The phones stay on the list for the next time. */
  async stop() {
    await this.remember(false);
    await this.inTurn(() => this.close());
  }

  createCode(profileId: string) {
    const { state, address } = this.status;
    if (state !== 'ready' || !address) {
      throw new ConflictException('Phones cannot connect yet');
    }
    const { code, shortCode, expiresAt } = this.pairing.create(profileId);
    // After the #, so that it never reaches a server's log.
    return { url: `${address}/phone/connect#${code}`, shortCode, expiresAt };
  }

  private remember(on: boolean) {
    const value = String(on);
    return this.prisma.setting.upsert({
      where: { key: ENABLED_KEY },
      create: { key: ENABLED_KEY, value },
      update: { value },
    });
  }

  private inTurn<T>(change: () => Promise<T>): Promise<T> {
    const result = this.queue.then(change);
    this.queue = result.catch(() => undefined);
    return result;
  }

  private async open() {
    if (this.entrance) return;
    const app = this.adapterHost.httpAdapter.getInstance<RequestListener>();
    const gate = new PhoneGate(this.devices, this.pairing, app);
    const entrance = createServer(gate.handle);
    await new Promise<void>((resolve, reject) => {
      entrance.once('error', reject);
      entrance.listen(0, '127.0.0.1', resolve);
    });
    this.entrance = entrance;

    const { port } = entrance.address() as AddressInfo;
    this.link = new PhoneLink(
      process.env.PRIPERFIN_PHONE_LINK_PATH as string,
      [
        '-dir',
        process.env.PRIPERFIN_PHONE_LINK_DIR as string,
        '-target',
        `127.0.0.1:${port}`,
      ],
      (status) => this.changed(status),
      (line) => this.logger.debug(line),
    );
    this.link.start();
  }

  private async close() {
    const { entrance, link } = this;
    this.entrance = null;
    this.link = null;
    this.pairing.clear();
    if (link) {
      await link.stop();
      this.changed({ state: 'off' });
    }
    if (entrance) {
      await new Promise<void>((resolve) => {
        entrance.close(() => resolve());
        entrance.closeAllConnections();
      });
    }
  }

  private changed(status: LinkStatus) {
    // The state and the problem only: a sign-in link must not end up in a log.
    if (
      status.state !== this.status.state ||
      status.message !== this.status.message
    ) {
      const problem = status.message ? ` (${status.message})` : '';
      this.logger.log(`Phone access: ${status.state}${problem}`);
    }
    this.status = status;
  }
}
