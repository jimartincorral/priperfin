import {
  Body,
  Controller,
  Get,
  Post,
  Put,
  UseGuards,
  UseInterceptors,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard';
import { CurrentProfile } from '../auth/decorators/current-profile.decorator';
import { Profile } from '../generated/client';
import { UntilChangedInterceptor } from '../prisma/until-changed.interceptor';
import { AssignSavingsDto, SavingsSourcesDto } from './savings-pot.dto';
import { SavingsPaceService } from './savings-pace.service';
import { SavingsPotService } from './savings-pot.service';

/** What the savings goals are filled from. */
@Controller('savings-goals/savings')
@UseGuards(SessionAuthGuard)
@UseInterceptors(UntilChangedInterceptor)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class SavingsPotController {
  constructor(
    private readonly pot: SavingsPotService,
    private readonly pace: SavingsPaceService,
  ) {}

  @Get()
  get(@CurrentProfile() profile: Profile) {
    return this.pot.get(profile.id);
  }

  /** What really reaches them, and when each goal is full at that pace. */
  @Get('pace')
  getPace(@CurrentProfile() profile: Profile) {
    return this.pace.get(profile.id);
  }

  @Put('sources')
  setSources(
    @Body() dto: SavingsSourcesDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.pot.setSources(dto, profile.id);
  }

  @Post('assign')
  assign(@Body() dto: AssignSavingsDto, @CurrentProfile() profile: Profile) {
    return this.pot.assign(dto.amounts, profile.id, dto.undo);
  }
}
