import {
  Body,
  Controller,
  Get,
  Post,
  Put,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard';
import { CurrentProfile } from '../auth/decorators/current-profile.decorator';
import { Profile } from '../generated/client';
import { AssignSavingsDto, SavingsSourcesDto } from './savings-pot.dto';
import { SavingsPotService } from './savings-pot.service';

/** What the savings goals are filled from. */
@Controller('savings-goals/savings')
@UseGuards(SessionAuthGuard)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class SavingsPotController {
  constructor(private readonly pot: SavingsPotService) {}

  @Get()
  get(@CurrentProfile() profile: Profile) {
    return this.pot.get(profile.id);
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
