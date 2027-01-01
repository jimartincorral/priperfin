import {
  Body,
  Controller,
  Get,
  Put,
  UseGuards,
  UseInterceptors,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { CurrentProfile } from '../auth/decorators/current-profile.decorator';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard';
import { Profile } from '../generated/client';
import { UntilChangedInterceptor } from '../prisma/until-changed.interceptor';
import { CushionGoalDto, EssentialsDto } from './cushion.dto';
import { CushionService } from './cushion.service';
import { GoalPaymentsService } from './goal-payments.service';

/** The safety cushion: how long the savings would last. */
@Controller('cushion')
@UseGuards(SessionAuthGuard)
@UseInterceptors(UntilChangedInterceptor)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class CushionController {
  constructor(
    private readonly cushion: CushionService,
    private readonly goals: GoalPaymentsService,
  ) {}

  @Get()
  get(@CurrentProfile() profile: Profile) {
    return this.cushion.get(profile.id);
  }

  @Put('essentials')
  setEssentials(
    @Body() dto: EssentialsDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.cushion.setEssentials(dto.categoryIds, profile.id);
  }

  /** Makes it a goal, or changes that goal. */
  @Put('goal')
  async setGoal(
    @Body() dto: CushionGoalDto,
    @CurrentProfile() profile: Profile,
  ) {
    await this.goals.setCushion(dto, profile.id);
    return this.cushion.get(profile.id);
  }
}
