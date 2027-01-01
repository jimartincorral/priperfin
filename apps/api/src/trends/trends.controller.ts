import {
  Controller,
  Get,
  Query,
  UseGuards,
  UseInterceptors,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard';
import { CurrentProfile } from '../auth/decorators/current-profile.decorator';
import { Profile } from '../generated/client';
import { UntilChangedInterceptor } from '../prisma/until-changed.interceptor';
import { NetWorthService } from './net-worth.service';
import { SpendingTrendsService } from './spending-trends.service';

class NetWorthQuery {
  /** Months to look back, this one included. Everything when left out. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(240)
  months?: number;
}

class SpendingQuery extends NetWorthQuery {
  @IsOptional()
  @IsString()
  accountId?: string;
}

/** How spending and net worth move over the months. */
@Controller('trends')
@UseGuards(SessionAuthGuard)
@UseInterceptors(UntilChangedInterceptor)
@UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
export class TrendsController {
  constructor(
    private readonly trends: SpendingTrendsService,
    private readonly netWorth: NetWorthService,
  ) {}

  @Get('spending')
  spending(@Query() query: SpendingQuery, @CurrentProfile() profile: Profile) {
    return this.trends.spending(
      profile.id,
      query.months,
      query.accountId || undefined,
    );
  }

  @Get('net-worth')
  history(@Query() query: NetWorthQuery, @CurrentProfile() profile: Profile) {
    return this.netWorth.history(profile.id, query.months);
  }
}
