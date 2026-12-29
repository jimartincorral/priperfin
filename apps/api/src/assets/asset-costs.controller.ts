import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Put,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { CurrentProfile } from '../auth/decorators/current-profile.decorator';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard';
import { Profile } from '../generated/client';
import { AssetCostsDto, PaymentCostDto, ReadingDto } from './asset-costs.dto';
import { AssetCostsService } from './asset-costs.service';

/** What a home or a car costs, and what belongs to it. */
@Controller('assets')
@UseGuards(SessionAuthGuard)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class AssetCostsController {
  constructor(private readonly costs: AssetCostsService) {}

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
}
