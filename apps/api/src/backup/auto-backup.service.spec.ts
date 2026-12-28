import { NotFoundException } from '@nestjs/common';

jest.mock('fs', () => ({
  ...jest.requireActual('fs'),
  promises: { unlink: jest.fn(), stat: jest.fn() },
}));

import { promises as fs } from 'fs';
import { AutoBackupService, KEPT, madeAt } from './auto-backup.service';

const now = new Date('2026-12-28T09:00:00Z');
const auto = (day: string, profile = 'p') =>
  `auto_${day}T06-00-00-000Z_${profile}.tar`;

describe('AutoBackupService', () => {
  const prisma = {
    profile: { findMany: jest.fn() },
    setting: {
      findUnique: jest.fn(),
      deleteMany: jest.fn(),
      upsert: jest.fn(),
    },
    account: { count: jest.fn() },
    transaction: { count: jest.fn() },
  };
  const backups = {
    listBackups: jest.fn(),
    createBackup: jest.fn(),
    restoreBackup: jest.fn(),
    pathOf: (f: string) => `/b/${f}`,
  };
  let files: Record<string, string[]>;
  const service = new AutoBackupService(prisma as any, backups as any);

  beforeEach(() => {
    jest.resetAllMocks();
    files = { p: [], q: [] };
    prisma.profile.findMany.mockResolvedValue([{ id: 'p' }, { id: 'q' }]);
    prisma.setting.findUnique.mockResolvedValue(null);
    prisma.account.count.mockResolvedValue(1);
    prisma.transaction.count.mockResolvedValue(5);
    backups.listBackups.mockImplementation((id: string) =>
      Promise.resolve(files[id]),
    );
    backups.createBackup.mockImplementation((id: string) => {
      files[id] = [auto('2026-12-28', id), ...files[id]];
      return Promise.resolve();
    });
    (fs.stat as jest.Mock).mockResolvedValue({ size: 2048 });
  });

  it('reads from the name when one was made', () => {
    expect(madeAt('auto_2026-12-28T06-01-02-345Z_p.tar.enc')).toBe(
      '2026-12-28T06:01:02.345Z',
    );
    expect(madeAt('backup_2026-12-28T06-01-02-345Z_p.tar')).toBeNull();
  });

  it('makes one a day for each profile', async () => {
    files.q = [auto('2026-12-28', 'q')];
    await service.run(now);
    expect(backups.createBackup.mock.calls).toEqual([['p', undefined, 'auto']]);
    await service.run(now);
    expect(backups.createBackup).toHaveBeenCalledTimes(1);
    await service.run(new Date('2026-12-29T00:10:00Z'));
    expect(backups.createBackup).toHaveBeenCalledTimes(3);
  });

  it("keeps the last ones, and never deletes the user's own", async () => {
    const own = 'backup_2020-01-01T00-00-00-000Z_p.tar';
    const days = Array.from({ length: KEPT }, (_, i) =>
      auto(`2026-12-${String(27 - i).padStart(2, '0')}`),
    );
    files.p = [...days, own];
    await service.run(now);
    expect((fs.unlink as jest.Mock).mock.calls).toEqual([
      [`/b/${days.at(-1)}`],
    ]);
  });

  it('deletes nothing when the new one could not be made', async () => {
    files.p = Array.from({ length: KEPT + 3 }, (_, i) =>
      auto(`2026-11-${String(28 - i).padStart(2, '0')}`),
    );
    backups.createBackup.mockRejectedValueOnce(new Error('disk full'));
    await service.run(now);
    expect(fs.unlink).not.toHaveBeenCalled();
    // The other profile still got its own
    expect(files.q).toHaveLength(1);
  });

  it('makes none when turned off, or when there is nothing to keep', async () => {
    prisma.setting.findUnique.mockImplementation(({ where }) =>
      Promise.resolve(
        where.key === 'auto_backup_profile_p' ? { value: 'off' } : null,
      ),
    );
    prisma.account.count.mockResolvedValue(0);
    prisma.transaction.count.mockResolvedValue(0);
    await service.run(now);
    expect(backups.createBackup).not.toHaveBeenCalled();
    expect((await service.get('p')).enabled).toBe(false);
    expect((await service.get('q')).enabled).toBe(true);
  });

  it('lists only the automatic ones', async () => {
    files.p = [auto('2026-12-27'), 'backup_2026-12-26T00-00-00-000Z_p.tar'];
    expect((await service.get('p')).backups).toEqual([
      {
        filename: auto('2026-12-27'),
        at: '2026-12-27T06:00:00.000Z',
        size: 2048,
      },
    ]);
  });

  it("restores one of the profile's own, and nothing else", async () => {
    files.p = [auto('2026-12-27')];
    await service.restore('p', auto('2026-12-27'));
    expect(backups.restoreBackup).toHaveBeenCalledWith(
      `/b/${auto('2026-12-27')}`,
      true,
      'p',
    );
    for (const other of [auto('2026-12-27', 'q'), '../secret.tar', '']) {
      await expect(service.restore('p', other)).rejects.toThrow(
        NotFoundException,
      );
    }
    expect(backups.restoreBackup).toHaveBeenCalledTimes(1);
  });
});
