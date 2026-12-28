import { createHash, randomBytes, randomInt } from 'crypto';

/** sha256 hex; codes and phone keys are only ever kept like this. */
export const fingerprint = (secret: string) =>
  createHash('sha256').update(secret).digest('hex');

/** 32 random bytes that fit in an address or a cookie. */
export const newSecret = () => randomBytes(32).toString('base64url');

/** What newSecret() makes; anything else is not worth looking up. */
export const isSecret = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);

// Without 0/O, 1/I/L: these are read off a screen and typed on a phone.
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const SHORT_LENGTH = 8;

export const CODE_LIFETIME_MS = 10 * 60 * 1000;
export const MAX_WRONG_SHORT_CODES = 30;

interface Grant {
  profileId: string;
  codeHash: string;
  shortCode: string;
  expiresAt: number;
}

/**
 * The codes that connect a phone: one long one inside the QR code, and a short
 * one to type when scanning is not possible. Using either spends both. They
 * live in memory only, for ten minutes, and a profile has one pair at a time.
 */
export class PhonePairing {
  private readonly grants = new Map<string, Grant>();
  private wrongShortCodes: number[] = [];

  constructor(private readonly now: () => number = Date.now) {}

  create(profileId: string) {
    const code = newSecret();
    const shortCode = Array.from(
      { length: SHORT_LENGTH },
      () => LETTERS[randomInt(LETTERS.length)],
    ).join('');
    const expiresAt = this.now() + CODE_LIFETIME_MS;
    this.grants.set(profileId, {
      profileId,
      codeHash: fingerprint(code),
      shortCode,
      expiresAt,
    });
    return {
      code,
      shortCode: `${shortCode.slice(0, 4)}-${shortCode.slice(4)}`,
      expiresAt: new Date(expiresAt),
    };
  }

  /** Spends the code from the QR code; the profile it belongs to, or null. */
  takeCode(code: string): string | null {
    const hash = fingerprint(code);
    return this.take((grant) => grant.codeHash === hash);
  }

  /**
   * Spends a typed code. Anyone on the internet can try these, so wrong ones
   * are counted for everybody together; the QR code keeps working meanwhile.
   */
  takeShortCode(typed: string): string | 'too-many' | null {
    const since = this.now() - CODE_LIFETIME_MS;
    this.wrongShortCodes = this.wrongShortCodes.filter((at) => at > since);
    if (this.wrongShortCodes.length >= MAX_WRONG_SHORT_CODES) return 'too-many';

    const code = typed.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const profileId = this.take((grant) => grant.shortCode === code);
    if (!profileId) this.wrongShortCodes.push(this.now());
    return profileId;
  }

  /** Whether the profile's code is still waiting for a phone to use it. */
  isWaiting(profileId: string): boolean {
    const grant = this.grants.get(profileId);
    return !!grant && grant.expiresAt > this.now();
  }

  clear() {
    this.grants.clear();
  }

  private take(matches: (grant: Grant) => boolean): string | null {
    for (const grant of this.grants.values()) {
      if (grant.expiresAt <= this.now()) this.grants.delete(grant.profileId);
      else if (matches(grant)) {
        this.grants.delete(grant.profileId);
        return grant.profileId;
      }
    }
    return null;
  }
}
