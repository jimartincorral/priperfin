import { BadRequestException, NotFoundException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { AuthService, RESET_PIN_ENV } from './auth.service';

/**
 * A small in-memory stand-in for the three tables the PIN reset touches, so
 * the tests exercise the real flow (hashing, settings, sessions) end to end.
 */
function fakePrisma() {
  const profiles = new Map<
    string,
    { id: string; name: string; pinHash: string }
  >();
  const settings = new Map<string, string>();
  const sessions: { profileId: string; token: string; expiresAt: Date }[] = [];

  const matchKey = (where: any, key: string) => {
    if (!where?.key) return true;
    if (typeof where.key === 'string') return where.key === key;
    if (where.key.startsWith) return key.startsWith(where.key.startsWith);
    if (where.key.in) return where.key.in.includes(key);
    return false;
  };

  const prisma: any = {
    profile: {
      findUnique: jest.fn(
        async ({ where }) =>
          [...profiles.values()].find((p) =>
            where.id ? p.id === where.id : p.name === where.name,
          ) ?? null,
      ),
      findMany: jest.fn(async () => [...profiles.values()]),
      update: jest.fn(async ({ where, data }) => {
        const p = profiles.get(where.id)!;
        Object.assign(p, data);
        return p;
      }),
    },
    setting: {
      findUnique: jest.fn(async ({ where }) =>
        settings.has(where.key)
          ? { key: where.key, value: settings.get(where.key) }
          : null,
      ),
      findMany: jest.fn(async ({ where } = {}) =>
        [...settings.entries()]
          .filter(([k]) => matchKey(where, k))
          .map(([key, value]) => ({ key, value })),
      ),
      upsert: jest.fn(async ({ where, update, create }) => {
        settings.set(
          where.key,
          settings.has(where.key) ? update.value : create.value,
        );
      }),
      delete: jest.fn(async ({ where }) => {
        if (!settings.delete(where.key)) throw new Error('not found');
      }),
      deleteMany: jest.fn(async ({ where }) => {
        let count = 0;
        for (const k of [...settings.keys()]) {
          if (matchKey(where, k)) {
            settings.delete(k);
            count++;
          }
        }
        return { count };
      }),
    },
    session: {
      create: jest.fn(async ({ data }) => {
        sessions.push(data);
        return data;
      }),
      deleteMany: jest.fn(async ({ where }) => {
        const before = sessions.length;
        for (let i = sessions.length - 1; i >= 0; i--) {
          if (sessions[i].profileId === where.profileId) sessions.splice(i, 1);
        }
        return { count: before - sessions.length };
      }),
    },
  };

  return { prisma, profiles, settings, sessions };
}

describe('AuthService PIN reset', () => {
  let db: ReturnType<typeof fakePrisma>;
  let service: AuthService;

  beforeEach(async () => {
    db = fakePrisma();
    db.profiles.set('p1', {
      id: 'p1',
      name: 'Ana',
      pinHash: await bcrypt.hash('2468', 4),
    });
    db.profiles.set('p2', {
      id: 'p2',
      name: 'Jose',
      pinHash: await bcrypt.hash('1357', 4),
    });
    db.sessions.push({ profileId: 'p1', token: 'old', expiresAt: new Date() });
    service = new AuthService(db.prisma);
    delete process.env[RESET_PIN_ENV];
  });

  afterAll(() => {
    delete process.env[RESET_PIN_ENV];
  });

  it('invalidates the old PIN and sessions and flags the profile', async () => {
    await service.requirePinReset('ana');

    await expect(service.login({ name: 'Ana', pin: '2468' })).rejects.toThrow(
      'Invalid profile name or PIN',
    );
    expect(db.sessions.filter((s) => s.profileId === 'p1')).toHaveLength(0);

    const profiles = await service.getAllProfiles();
    expect(profiles.find((p) => p.name === 'Ana')?.pinResetRequired).toBe(true);
    expect(profiles.find((p) => p.name === 'Jose')?.pinResetRequired).toBe(
      false,
    );
  });

  it('rejects an unknown profile name', async () => {
    await expect(service.requirePinReset('Nobody')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('lets the profile choose a new PIN once, then sign in with it', async () => {
    await service.requirePinReset('Ana');

    const result = await service.completePinReset('Ana', '9753');
    expect(result.token).toBeTruthy();
    expect(result.profile.name).toBe('Ana');

    // The reset is used up
    await expect(
      service.completePinReset('Ana', '1111'),
    ).rejects.toBeInstanceOf(BadRequestException);
    const login = await service.login({ name: 'Ana', pin: '9753' });
    expect(login.token).toBeTruthy();
    expect(db.settings.get('pin_length_profile_p1')).toBe('4');
  });

  it('refuses to set a PIN for a profile with no reset pending', async () => {
    await expect(
      service.completePinReset('Jose', '9753'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(await bcrypt.compare('1357', db.profiles.get('p2')!.pinHash)).toBe(
      true,
    );
  });

  it('applies the environment variable once while it stays set', async () => {
    process.env[RESET_PIN_ENV] = 'Ana';
    await service.onApplicationBootstrap();
    await service.completePinReset('Ana', '9753');

    // Restart with the variable still set: the new PIN survives
    await service.onApplicationBootstrap();
    expect(
      (await service.login({ name: 'Ana', pin: '9753' })).token,
    ).toBeTruthy();

    // Clearing it, then setting it again, resets again
    delete process.env[RESET_PIN_ENV];
    await service.onApplicationBootstrap();
    process.env[RESET_PIN_ENV] = 'Ana';
    await service.onApplicationBootstrap();
    await expect(service.login({ name: 'Ana', pin: '9753' })).rejects.toThrow();
  });

  it('does not fail startup for an unknown profile', async () => {
    process.env[RESET_PIN_ENV] = 'Nobody';
    await expect(service.onApplicationBootstrap()).resolves.toBeUndefined();
    expect(db.settings.has('pin_reset_env_applied')).toBe(false);
  });
});
