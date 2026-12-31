import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
  UseInterceptors,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard';
import { PayeeTitlesInterceptor } from '../payees/payee-titles.interceptor';
import { UntilChangedInterceptor } from '../prisma/until-changed.interceptor';
import { CurrentProfile } from '../auth/decorators/current-profile.decorator';
import { Profile } from '../generated/client';
import { RecurringService } from './recurring.service';
import { CreateRecurringDto, UpdateRecurringDto } from './recurring.dto';

const validate = new ValidationPipe({
  transform: true,
  whitelist: true,
  forbidNonWhitelisted: true,
});

/** Bills and subscriptions. See recurring-engine.ts for how they are followed. */
@Controller('recurring')
@UseGuards(SessionAuthGuard)
@UseInterceptors(UntilChangedInterceptor, PayeeTitlesInterceptor)
export class RecurringController {
  constructor(private readonly recurring: RecurringService) {}

  @Get()
  getOverview(@CurrentProfile() profile: Profile) {
    return this.recurring.getOverview(profile.id);
  }

  @Post()
  @UsePipes(validate)
  create(@Body() dto: CreateRecurringDto, @CurrentProfile() profile: Profile) {
    return this.recurring.create(dto, profile.id);
  }

  /** Takes a suggestion as it came and never suggests it again. */
  @Post('dismiss')
  @UsePipes(validate)
  dismiss(@Body() dto: CreateRecurringDto, @CurrentProfile() profile: Profile) {
    return this.recurring.dismiss(dto, profile.id);
  }

  @Post(':id/skip')
  skip(@Param('id') id: string, @CurrentProfile() profile: Profile) {
    return this.recurring.skip(id, profile.id);
  }

  @Patch(':id')
  @UsePipes(validate)
  update(
    @Param('id') id: string,
    @Body() dto: UpdateRecurringDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.recurring.update(id, dto, profile.id);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @CurrentProfile() profile: Profile) {
    return this.recurring.remove(id, profile.id);
  }
}
