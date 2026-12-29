import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/** An Enable Banking application: what every request to it is signed with. */
export interface BankCredentials {
  appId: string;
  key: string;
  redirectUrl: string | null;
}

const FIELDS = {
  appId: 'enable_banking_app_id',
  key: 'enable_banking_key',
  redirectUrl: 'enable_banking_redirect_url',
} as const;

type Field = keyof typeof FIELDS;
const ALL = Object.keys(FIELDS) as Field[];

/**
 * Where a profile's own application is stored. Not under the prefix of the
 * settings a profile may read by name: these never leave the server, not in a
 * backup either.
 */
const ownKey = (profileId: string, field: Field) =>
  `${FIELDS[field]}_profile_${profileId}`;

/** Every setting that holds a profile's own application. */
export const ownBankCredentialKeys = (profileId: string) =>
  ALL.map((field) => ownKey(profileId, field));

/**
 * The Enable Banking applications of this installation: one that all profiles
 * share, and one of its own for each profile that wants it. An application for
 * personal use only reaches the bank accounts its owner linked to it, so people
 * who do not share theirs each need one.
 */
@Injectable()
export class BankCredentialsService {
  constructor(private prisma: PrismaService) {}

  /** The application all profiles share, when it is complete. */
  shared(): Promise<BankCredentials | null> {
    return this.read((field) => FIELDS[field]);
  }

  /** The profile's own application, when it has one. */
  own(profileId: string): Promise<BankCredentials | null> {
    return this.read((field) => ownKey(profileId, field));
  }

  /** The one this profile connects banks with: its own, else the shared one. */
  async current(profileId: string): Promise<BankCredentials> {
    const credentials = (await this.own(profileId)) ?? (await this.shared());
    if (!credentials) {
      throw new BadRequestException(
        'Enable Banking credentials are not configured. Please configure Application ID and Private Key in Settings.',
      );
    }
    return credentials;
  }

  /**
   * The application a bank was connected with, the only one that can read it;
   * null when it is no longer here. Connections from before profiles could
   * have their own do not say, and were all made with the shared one.
   */
  async forConnection(
    connection: { appId?: string | null },
    profileId: string,
  ): Promise<BankCredentials | null> {
    const shared = await this.shared();
    if (!connection.appId) return shared;
    const own = await this.own(profileId);
    return [own, shared].find((c) => c && c.appId === connection.appId) ?? null;
  }

  /** What is stored, without giving any of it away. */
  async status(profileId: string) {
    const [own, sharedAppId, sharedKey, sharedUrl] = await Promise.all([
      this.own(profileId),
      this.value(FIELDS.appId),
      this.value(FIELDS.key),
      this.value(FIELDS.redirectUrl),
    ]);
    return {
      hasAppId: !!own || !!sharedAppId,
      hasKey: !!own || !!sharedKey,
      redirectUrl: own?.redirectUrl || sharedUrl,
      ownApplication: !!own,
      sharedApplication: !!sharedAppId && !!sharedKey,
    };
  }

  /** Changes the fields given; the others stay as they are. */
  async saveShared(fields: Partial<Record<Field, string>>) {
    await this.write(fields, (field) => FIELDS[field]);
  }

  async saveOwn(profileId: string, fields: Partial<Record<Field, string>>) {
    const existing = await this.own(profileId);
    // Half of one would be passed over, and the shared one used without a word.
    if (
      !(fields.appId ?? existing?.appId)?.trim() ||
      !(fields.key ?? existing?.key)?.trim()
    ) {
      throw new BadRequestException(
        'Your own application needs both its Application ID and its private key',
      );
    }
    await this.write(fields, (field) => ownKey(profileId, field));
  }

  async removeOwn(profileId: string) {
    await this.prisma.setting.deleteMany({
      where: { key: { in: ownBankCredentialKeys(profileId) } },
    });
  }

  private async value(key: string): Promise<string | null> {
    const setting = await this.prisma.setting.findUnique({ where: { key } });
    return setting?.value || null;
  }

  private async read(
    keyOf: (field: Field) => string,
  ): Promise<BankCredentials | null> {
    const [appId, key, redirectUrl] = await Promise.all(
      ALL.map((field) => this.value(keyOf(field))),
    );
    return appId && key ? { appId, key, redirectUrl } : null;
  }

  private async write(
    fields: Partial<Record<Field, string>>,
    keyOf: (field: Field) => string,
  ) {
    for (const field of ALL) {
      const value = fields[field]?.trim();
      if (value === undefined) continue;
      const key = keyOf(field);
      await this.prisma.setting.upsert({
        where: { key },
        update: { value },
        create: { key, value },
      });
    }
  }
}
