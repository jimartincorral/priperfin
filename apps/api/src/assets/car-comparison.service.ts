import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CarComparisonDto } from './car-comparison.dto';

/**
 * What was typed in to compare a car with others. The comparison itself runs in
 * the browser: apps/web/src/utils/car-choice.ts.
 */
@Injectable()
export class CarComparisonService {
  constructor(private prisma: PrismaService) {}

  /** Null: nothing was compared yet. */
  async get(assetId: string, profileId: string) {
    const car = await this.car(assetId, profileId);
    return car.comparison
      ? (JSON.parse(car.comparison.choicesJson) as CarComparisonDto)
      : null;
  }

  async set(assetId: string, dto: CarComparisonDto, profileId: string) {
    const car = await this.car(assetId, profileId);
    if (car.kind !== 'CAR') {
      throw new BadRequestException(
        'Only a car can be compared with another car',
      );
    }
    const choicesJson = JSON.stringify(dto);
    await this.prisma.carComparison.upsert({
      where: { assetId },
      create: { assetId, choicesJson },
      update: { choicesJson },
    });
    return dto;
  }

  private async car(id: string, profileId: string) {
    const row = await this.prisma.asset.findFirst({
      where: { id, profileId },
      select: { kind: true, comparison: { select: { choicesJson: true } } },
    });
    if (!row) throw new NotFoundException('Not found among your valuables');
    return row;
  }
}
