import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  UseGuards,
  UseInterceptors,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { PayeeTitlesInterceptor } from '../payees/payee-titles.interceptor';
import { CurrentProfile } from '../auth/decorators/current-profile.decorator';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard';
import { Profile } from '../generated/client';
import { FollowDto, PaidDto } from './goal-payments.dto';
import { GoalPaymentsService } from './goal-payments.service';
import { UntilChangedInterceptor } from '../prisma/until-changed.interceptor';

/** Goals for the last payment of a loan or for a bill, and the paid ones. */
@Controller('savings-goals')
@UseGuards(SessionAuthGuard)
@UseInterceptors(UntilChangedInterceptor, PayeeTitlesInterceptor)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class GoalPaymentsController {
  constructor(private readonly payments: GoalPaymentsService) {}

  @Get('paid')
  paid(@CurrentProfile() profile: Profile) {
    return this.payments.paid(profile.id);
  }

  @Post('follow')
  follow(@Body() dto: FollowDto, @CurrentProfile() profile: Profile) {
    return this.payments.follow(dto, profile.id);
  }

  @Delete(':id/follow')
  unfollow(@Param('id') id: string, @CurrentProfile() profile: Profile) {
    return this.payments.unfollow(id, profile.id);
  }

  @Post(':id/paid')
  markPaid(
    @Param('id') id: string,
    @Body() dto: PaidDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.payments.markPaid(id, dto, profile.id);
  }

  /** `id` is the paid goal's, as the list gives it. */
  @Delete(':id/paid')
  markUnpaid(@Param('id') id: string, @CurrentProfile() profile: Profile) {
    return this.payments.markUnpaid(id, profile.id);
  }
}
