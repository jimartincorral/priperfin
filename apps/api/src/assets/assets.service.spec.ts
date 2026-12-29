import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AssetsService } from './assets.service';

describe('AssetsService.setValue', () => {
  const prisma = {
    asset: { findFirst: jest.fn() },
    assetValue: {
      findUnique: jest.fn(),
      updateMany: jest.fn(),
      upsert: jest.fn(),
    },
    $transaction: jest.fn(),
  };
  const service = new AssetsService(prisma as any);

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.$transaction.mockImplementation((work: any) => work(prisma));
    prisma.asset.findFirst.mockResolvedValue({
      id: 'a',
      _count: { values: 2 },
    });
    prisma.assetValue.findUnique.mockResolvedValue(null);
    prisma.assetValue.updateMany.mockResolvedValue({ count: 1 });
  });

  it('adds one, or replaces the one of that day', async () => {
    for (const was of [undefined, '2020-01-05']) {
      await service.setValue('a', { day: '2020-01-05', value: 1, was }, 'p');
      expect(prisma.assetValue.upsert).toHaveBeenLastCalledWith({
        where: { assetId_day: { assetId: 'a', day: '2020-01-05' } },
        create: { assetId: 'a', day: '2020-01-05', value: 1 },
        update: { value: 1 },
      });
    }
    expect(prisma.assetValue.updateMany).not.toHaveBeenCalled();
  });

  it('moves one that was typed in for the wrong day', async () => {
    const dto = { day: '2019-01-05', value: 120000, was: '2020-01-05' };
    await service.setValue('a', dto, 'p');
    expect(prisma.assetValue.updateMany).toHaveBeenCalledWith({
      where: { assetId: 'a', day: '2020-01-05' },
      data: { day: '2019-01-05', value: 120000 },
    });
    expect(prisma.assetValue.upsert).not.toHaveBeenCalled();
  });

  it('never onto another one, and not one that is gone', async () => {
    const dto = { day: '2019-01-05', value: 1, was: '2020-01-05' };
    prisma.assetValue.findUnique.mockResolvedValueOnce({ id: 'v' });
    await expect(service.setValue('a', dto, 'p')).rejects.toThrow(
      BadRequestException,
    );
    expect(prisma.assetValue.updateMany).not.toHaveBeenCalled();
    prisma.assetValue.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.setValue('a', dto, 'p')).rejects.toThrow(
      NotFoundException,
    );
  });

  it("only the user's own, and never ahead", async () => {
    await expect(
      service.setValue('a', { day: '2999-01-01', value: 1 }, 'p'),
    ).rejects.toThrow(BadRequestException);
    prisma.asset.findFirst.mockResolvedValue(null);
    await expect(
      service.setValue('a', { day: '2020-01-01', value: 1 }, 'p'),
    ).rejects.toThrow(NotFoundException);
  });
});
