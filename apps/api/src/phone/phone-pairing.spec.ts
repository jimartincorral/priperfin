import {
  CODE_LIFETIME_MS,
  MAX_WRONG_SHORT_CODES,
  PhonePairing,
} from './phone-pairing';

describe('PhonePairing', () => {
  let now: number;
  let pairing: PhonePairing;

  beforeEach(() => {
    now = Date.UTC(2026, 0, 1);
    pairing = new PhonePairing(() => now);
  });

  it('gives the profile once, by either code', () => {
    const first = pairing.create('ana');
    expect(pairing.takeCode(first.code)).toBe('ana');
    expect(pairing.takeCode(first.code)).toBeNull();
    expect(pairing.takeShortCode(first.shortCode)).toBeNull();

    const second = pairing.create('ana');
    expect(pairing.takeShortCode(second.shortCode)).toBe('ana');
    expect(pairing.takeCode(second.code)).toBeNull();
  });

  it('takes a short code however it is typed', () => {
    const { shortCode } = pairing.create('ana');
    expect(shortCode).toMatch(/^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
    const typed = ` ${shortCode.toLowerCase().replace('-', ' ')} `;
    expect(pairing.takeShortCode(typed)).toBe('ana');
  });

  it('expires after ten minutes', () => {
    const { code, expiresAt } = pairing.create('ana');
    expect(expiresAt.getTime()).toBe(now + CODE_LIFETIME_MS);
    now += CODE_LIFETIME_MS;
    expect(pairing.takeCode(code)).toBeNull();
  });

  it('keeps one pair of codes per profile, and other profiles apart', () => {
    const old = pairing.create('ana');
    const other = pairing.create('luis');
    const latest = pairing.create('ana');
    expect(pairing.takeCode(old.code)).toBeNull();
    expect(pairing.takeCode(other.code)).toBe('luis');
    expect(pairing.takeCode(latest.code)).toBe('ana');
  });

  it('stops taking typed codes after too many wrong ones, for a while', () => {
    for (let i = 0; i < MAX_WRONG_SHORT_CODES; i++) {
      expect(pairing.takeShortCode('AAAA-AAAA')).toBeNull();
    }
    const { shortCode } = pairing.create('ana');
    expect(pairing.takeShortCode(shortCode)).toBe('too-many');
    // The QR code is not something anyone can guess, so it still works.
    expect(pairing.takeCode(pairing.create('ana').code)).toBe('ana');

    now += CODE_LIFETIME_MS;
    expect(pairing.takeShortCode(pairing.create('ana').shortCode)).toBe('ana');
  });
});
