import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Put,
  UseGuards,
  UseInterceptors,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { PayeeTitlesInterceptor } from '../payees/payee-titles.interceptor';
import { CurrentProfile } from '../auth/decorators/current-profile.decorator';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard';
import { Profile } from '../generated/client';
import { AssetCostsDto, PaymentCostDto, ReadingDto } from './asset-costs.dto';
import { AssetCostsService } from './asset-costs.service';
import { CarComparisonDto } from './car-comparison.dto';
import { CarComparisonService } from './car-comparison.service';
import { UntilChangedInterceptor } from '../prisma/until-changed.interceptor';

/** What a home or a car costs, and what belongs to it. */
@Controller('assets')
@UseGuards(SessionAuthGuard)
@UseInterceptors(UntilChangedInterceptor, PayeeTitlesInterceptor)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class AssetCostsController {
  constructor(
    private readonly costs: AssetCostsService,
    private readonly comparison: CarComparisonService,
  ) {}

  @Get('costs')
  overview(@CurrentProfile() profile: Profile) {
    return this.costs.overview(profile.id);
  }

  @Put('payments/:transactionId')
  setPayment(
    @Param('transactionId') transactionId: string,
    @Body() dto: PaymentCostDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.costs.setPayment(transactionId, dto, profile.id);
  }

  @Put(':id/costs')
  setCosts(
    @Param('id') id: string,
    @Body() dto: AssetCostsDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.costs.setCosts(id, dto, profile.id);
  }

  @Put(':id/readings')
  setReading(
    @Param('id') id: string,
    @Body() dto: ReadingDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.costs.setReading(id, dto, profile.id);
  }

  @Delete(':id/readings/:day')
  removeReading(
    @Param('id') id: string,
    @Param('day') day: string,
    @CurrentProfile() profile: Profile,
  ) {
    return this.costs.removeReading(id, day, profile.id);
  }

  @Get(':id/comparison')
  async getComparison(
    @Param('id') id: string,
    @CurrentProfile() profile: Profile,
  ) {
    // Null alone would be an empty answer
    return { comparison: await this.comparison.get(id, profile.id) };
  }

  @Put(':id/comparison')
  setComparison(
    @Param('id') id: string,
    @Body() dto: CarComparisonDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.comparison.set(id, dto, profile.id);
  }
}
