import { BadRequestException } from '@nestjs/common';

jest.mock('../prisma/prisma.service', () => ({
  PrismaService: jest.fn(),
}));

import { SettingsService } from './settings.service';

/** A Setting table held in memory, with accounts acc1 (p1) and acc2 (p2). */
function fakePrisma(rows: Record<string, string>) {
  const table = new Map(Object.entries(rows));
  const accounts = [
    { id: 'acc1', profileId: 'p1' },
    { id: 'acc2', profileId: 'p2' },
  ];
  const prisma: any = {
    table,
    setting: {
      findMany: async () => [...table].map(([key, value]) => ({ key, value })),
      findUnique: async ({ where: { key } }: any) =>
        table.has(key) ? { key, value: table.get(key) } : null,
      upsert: async ({ where: { key }, update, create }: any) => {
        if (!table.has(key)) table.set(key, create.value);
        else if (update.value !== undefined) table.set(key, update.value);
      },
      delete: async ({ where: { key } }: any) => table.delete(key),
    },
    profile: { findMany: async () => [{ id: 'p1' }, { id: 'p2' }] },
    account: {
      findMany: async ({ where }: any) =>
        accounts.filter((a) => a.profileId === where.profileId),
      findFirst: async ({ where }: any) =>
        accounts.find(
          (a) => a.id === where.id && a.profileId === where.profileId,
        ) ?? null,
    },
  };
  prisma.$transaction = (fn: any) => fn(prisma);
  return prisma;
}

describe('SettingsService', () => {
  it('keeps the savings pot and starting balances per profile', async () => {
    const service = new SettingsService(fakePrisma({}));

    await service.update('goals_total_savings', '5000', 'p1');
    await service.update('starting_balance_all_2026-12', '1234', 'p1');

    expect(await service.findOne('goals_total_savings', 'p1')).toBe('5000');
    expect(await service.findOne('goals_total_savings', 'p2')).toBeNull();
    expect(await service.findAll('p2')).toEqual([]);
    expect(await service.findAll('p1')).toEqual([
      { key: 'goals_total_savings', value: '5000' },
      { key: 'starting_balance_all_2026-12', value: '1234' },
    ]);
  });

  it('shares the currency', async () => {
    const service = new SettingsService(fakePrisma({}));
    await service.update('currency', 'GBP', 'p1');
    expect(await service.findOne('currency', 'p2')).toBe('GBP');
  });

  it.each([
    'pin_reset_profile_p2',
    'pin_length_profile_p1',
    'pin_reset_env_applied',
    'enable_banking_key',
    'enable_banking_key_profile_p1',
    'ha_user_profile_u1',
    'ha_last_import_profile_p1',
    'profile_p2:goals_total_savings',
    'starting_balance_all_whatever',
    'something_else',
  ])('neither reads nor writes %s', async (key) => {
    const prisma = fakePrisma({ [key]: 'untouched' });
    const service = new SettingsService(prisma);

    await expect(service.update(key, 'x', 'p1')).rejects.toThrow(
      BadRequestException,
    );
    expect(prisma.table.get(key)).toBe('untouched');
    expect(await service.findOne(key, 'p1')).toBeNull();
    expect(await service.findAll('p1')).toEqual([]);
  });

  it("limits an account's bank balance to the profile that has the account", async () => {
    const service = new SettingsService(
      fakePrisma({
        balance_verified_account_acc1: '10',
        balance_verified_acc1_2025_3: '7',
        balance_verified_account_acc2: '20',
      }),
    );

    expect((await service.findAll('p1')).map((s) => s.key)).toEqual([
      'balance_verified_account_acc1',
      'balance_verified_acc1_2025_3',
    ]);
    expect(
      await service.findOne('balance_verified_account_acc2', 'p1'),
    ).toBeNull();
    await expect(
      service.update('balance_verified_account_acc2', '0', 'p1'),
    ).rejects.toThrow(BadRequestException);
  });

  it('gives every profile a copy of the figures older versions shared', async () => {
    const prisma = fakePrisma({
      goals_total_savings: '5000',
      'starting_balance_all_2026-11': '1234',
      balance_verified_account_all: '99',
      // p2 already has its own: kept
      'profile_p2:goals_total_savings': '80',
      currency: 'EUR',
      pin_length_profile_p1: '4',
    });
    const service = new SettingsService(prisma);

    await service.onModuleInit();
    await service.onModuleInit(); // a second start changes nothing

    expect(Object.fromEntries(prisma.table)).toEqual({
      'profile_p1:goals_total_savings': '5000',
      'profile_p2:goals_total_savings': '80',
      'profile_p1:starting_balance_all_2026-11': '1234',
      'profile_p2:starting_balance_all_2026-11': '1234',
      'profile_p1:balance_verified_account_all': '99',
      'profile_p2:balance_verified_account_all': '99',
      currency: 'EUR',
      pin_length_profile_p1: '4',
    });
  });
});
