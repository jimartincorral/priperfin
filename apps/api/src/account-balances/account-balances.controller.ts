import {
  BadRequestException,
  Controller,
  Get,
  Post,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { AccountBalanceDto } from './account-balances.dto';
import { AccountBalancesService } from './account-balances.service';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard';
import { CurrentProfile } from '../auth/decorators/current-profile.decorator';
import { Profile } from '../generated/client';

/** The day asked for, today without one. */
function dayFrom(text: string | undefined): Date {
  const day = text ? new Date(text) : new Date();
  if (isNaN(day.getTime())) {
    throw new BadRequestException('date must be YYYY-MM-DD');
  }
  return day;
}

@Controller('account-balances')
@UseGuards(SessionAuthGuard)
@UsePipes(new ValidationPipe({ transform: true }))
export class AccountBalancesController {
  constructor(private readonly service: AccountBalancesService) {}

  @Get()
  findAll(
    @CurrentProfile() profile: Profile,
    @Query('accountId') accountId?: string,
  ) {
    return this.service.findAll(profile.id, accountId || null);
  }

  @Get('latest')
  async findLatest(
    @CurrentProfile() profile: Profile,
    @Query('beforeDate') beforeDate: string,
    @Query('accountId') accountId?: string,
  ) {
    return this.service.findLatestBeforeOrOn(
      dayFrom(beforeDate),
      profile.id,
      accountId || null,
    );
  }

  @Get('calculate')
  async calculateAtDate(
    @CurrentProfile() profile: Profile,
    @Query('date') date: string,
    @Query('accountId') accountId?: string,
  ) {
    return this.service.calculateBalanceAtDate(
      dayFrom(date),
      profile.id,
      accountId || null,
    );
  }

  @Post()
  async upsert(
    @CurrentProfile() profile: Profile,
    @Body() body: AccountBalanceDto,
  ) {
    const date = new Date(body.asOfDate);
    return this.service.upsert(
      date,
      body.balance,
      profile.id,
      body.accountId || null,
      body.notes,
    );
  }

  @Delete(':id')
  delete(@Param('id') id: string, @CurrentProfile() profile: Profile) {
    return this.service.delete(id, profile.id);
  }
}
