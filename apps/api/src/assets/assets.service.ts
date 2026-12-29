import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/client';
import { PrismaService } from '../prisma/prisma.service';
import { fromCents } from '../monthly-balances/ledger';
import { checkDay, dayOf } from '../investments/payments';
import { AssetFacts, assetWorth } from './asset-engine';
import { AssetDto, CreateAssetDto, SetAssetValueDto } from './assets.dto';

const WITH_VALUES = {
  values: { orderBy: { day: 'asc' } },
} satisfies Prisma.AssetInclude;

type AssetRow = Prisma.AssetGetPayload<{ include: typeof WITH_VALUES }>;

const factsOf = (row: AssetRow): AssetFacts => ({
  yearlyChange: row.yearlyChange?.toNumber() ?? null,
  values: row.values.map((v) => ({ day: v.day, value: v.value.toNumber() })),
});

/** What the user owns besides money: a home, a car, other valuables. */
@Injectable()
export class AssetsService {
  constructor(private prisma: PrismaService) {}

  async findAll(profileId: string, now = new Date()) {
    const today = dayOf(now);
    return (await this.load(profileId)).map((row) => {
      const facts = factsOf(row);
      return {
        id: row.id,
        name: row.name,
        kind: row.kind,
        yearlyChange: facts.yearlyChange,
        worth: fromCents(assetWorth(facts, today)),
        valuedOn: facts.values.filter((v) => v.day <= today).at(-1)?.day,
        values: [...facts.values].reverse(),
      };
    });
  }

  /** What each is made of, for net worth. */
  async facts(profileId: string) {
    return (await this.load(profileId)).map((row) => ({
      id: row.id,
      name: row.name,
      facts: factsOf(row),
    }));
  }

  async create({ worth, ...dto }: CreateAssetDto, profileId: string) {
    checkDay(worth.day);
    const { id } = await this.prisma.asset.create({
      data: {
        name: dto.name,
        kind: dto.kind,
        yearlyChange: dto.yearlyChange ?? null,
        profileId,
        values: { create: { day: worth.day, value: worth.value } },
      },
      select: { id: true },
    });
    return { id };
  }

  async update(id: string, dto: AssetDto, profileId: string) {
    await this.owned(id, profileId);
    await this.prisma.asset.update({
      where: { id },
      data: {
        name: dto.name,
        kind: dto.kind,
        yearlyChange: dto.yearlyChange ?? null,
      },
    });
    return { id };
  }

  /** A loan that paid for it stays. */
  async remove(id: string, profileId: string) {
    await this.owned(id, profileId);
    await this.prisma.asset.delete({ where: { id } });
    return { id };
  }

  /** One a day. With `was`, the one of that day was typed in wrong. */
  async setValue(
    id: string,
    { day, value, was }: SetAssetValueDto,
    profileId: string,
  ) {
    await this.owned(id, profileId);
    checkDay(day);
    if (was && was !== day) {
      await this.prisma.$transaction(async (tx) => {
        const taken = await tx.assetValue.findUnique({
          where: { assetId_day: { assetId: id, day } },
        });
        if (taken) {
          throw new BadRequestException(
            'There is already a value for that day',
          );
        }
        const { count } = await tx.assetValue.updateMany({
          where: { assetId: id, day: was },
          data: { day, value },
        });
        if (!count) throw new NotFoundException('That value is not there');
      });
      return { id };
    }
    await this.prisma.assetValue.upsert({
      where: { assetId_day: { assetId: id, day } },
      create: { assetId: id, day, value },
      update: { value },
    });
    return { id };
  }

  async removeValue(id: string, day: string, profileId: string) {
    const { _count } = await this.owned(id, profileId);
    if (_count.values <= 1) {
      throw new BadRequestException('It needs at least one value');
    }
    await this.prisma.assetValue.deleteMany({ where: { assetId: id, day } });
    return { id };
  }

  private load(profileId: string): Promise<AssetRow[]> {
    return this.prisma.asset.findMany({
      where: { profileId },
      orderBy: { name: 'asc' },
      include: WITH_VALUES,
    });
  }

  private async owned(id: string, profileId: string) {
    const row = await this.prisma.asset.findFirst({
      where: { id, profileId },
      select: { id: true, _count: { select: { values: true } } },
    });
    if (!row) throw new NotFoundException('Not found among your valuables');
    return row;
  }
}
