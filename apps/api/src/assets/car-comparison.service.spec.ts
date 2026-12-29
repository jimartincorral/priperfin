import { ValidationPipe } from '@nestjs/common';
import { CarComparisonDto } from './car-comparison.dto';
import { CarComparisonService } from './car-comparison.service';

const car = (over: object = {}) => ({
  name: 'Blue one',
  price: 24000,
  age: 0,
  fees: 500,
  borrowed: 12000,
  rate: 6.9,
  months: 48,
  final: null,
  energy: 'PETROL',
  uses: 5.4,
  unitPrice: null,
  loses: null,
  parts: [{ key: 'bill|b', name: 'Insurance', amount: 480 }],
  ...over,
});
const comparison = (over: object = {}) => ({
  when: 'last',
  years: 5,
  kmPerYear: null,
  sellFor: null,
  handBack: false,
  earlyFee: 0,
  repairs: 0,
  loses: null,
  cars: [car()],
  ...over,
});

describe('CarComparisonDto', () => {
  const pipe = new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  const check = (value: object): Promise<unknown> =>
    pipe.transform(value, { type: 'body', metatype: CarComparisonDto });

  it('takes a whole comparison', async () => {
    await expect(check(comparison())).resolves.toMatchObject(comparison());
    await expect(
      check(comparison({ when: '2028-06', kmPerYear: 12000, cars: [] })),
    ).resolves.toBeDefined();
  });

  it.each([
    ['another day', { when: '2028-13' }],
    ['another span', { years: 4 }],
    ['a fourth car', { cars: [car(), car(), car(), car()] }],
    ['a car without a price', { cars: [car({ price: 0 })] }],
    ['a car without a name', { cars: [car({ name: '' })] }],
    ['a cost below zero', { cars: [car({ parts: [{ amount: -1 }] })] }],
    ['anything else', { note: 'x' }],
  ])('refuses %s', async (_, over) => {
    await expect(check(comparison(over))).rejects.toThrow();
  });
});

describe('CarComparisonService', () => {
  const prisma = {
    asset: { findFirst: jest.fn() },
    carComparison: { upsert: jest.fn() },
  };
  const service = new CarComparisonService(prisma as never);
  const dto = comparison() as CarComparisonDto;

  beforeEach(() => jest.resetAllMocks());

  it('gives back what was saved, and null before that', async () => {
    prisma.asset.findFirst.mockResolvedValue({ kind: 'CAR', comparison: null });
    expect(await service.get('car', 'p')).toBeNull();
    prisma.asset.findFirst.mockResolvedValue({
      kind: 'CAR',
      comparison: { choicesJson: JSON.stringify(dto) },
    });
    expect(await service.get('car', 'p')).toEqual(dto);
    expect(prisma.asset.findFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { id: 'car', profileId: 'p' } }),
    );
  });

  it('keeps one comparison per car', async () => {
    prisma.asset.findFirst.mockResolvedValue({ kind: 'CAR', comparison: null });
    await service.set('car', dto, 'p');
    const choicesJson = JSON.stringify(dto);
    expect(prisma.carComparison.upsert).toHaveBeenCalledWith({
      where: { assetId: 'car' },
      create: { assetId: 'car', choicesJson },
      update: { choicesJson },
    });
  });

  it('refuses a home, and what is not theirs', async () => {
    prisma.asset.findFirst.mockResolvedValue({
      kind: 'HOME',
      comparison: null,
    });
    await expect(service.set('flat', dto, 'p')).rejects.toThrow(
      'Only a car can be compared with another car',
    );
    prisma.asset.findFirst.mockResolvedValue(null);
    await expect(service.get('car', 'other')).rejects.toThrow(
      'Not found among your valuables',
    );
    await expect(service.set('car', dto, 'other')).rejects.toThrow(
      'Not found among your valuables',
    );
    expect(prisma.carComparison.upsert).not.toHaveBeenCalled();
  });
});
