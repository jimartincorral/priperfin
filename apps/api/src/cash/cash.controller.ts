import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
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
import { CashService } from './cash.service';
import {
  CountDto,
  CreateWalletDto,
  ExplainDto,
  SearchDto,
  SpentOnDayDto,
  WalletDto,
  WithdrawalsDto,
} from './cash.dto';

/** Wallets: what was taken out of the bank in cash, and what it went on. */
@Controller('cash')
@UseGuards(SessionAuthGuard)
@UseInterceptors(UntilChangedInterceptor, PayeeTitlesInterceptor)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class CashController {
  constructor(private readonly cash: CashService) {}

  @Get()
  overview(@CurrentProfile() profile: Profile) {
    return this.cash.overview(profile.id);
  }

  @Get('withdrawals')
  search(@Query() query: SearchDto, @CurrentProfile() profile: Profile) {
    return this.cash.search(profile.id, query.search);
  }

  @Post('withdrawals/leave-out')
  takeOut(@Body() dto: WithdrawalsDto, @CurrentProfile() profile: Profile) {
    return this.cash.takeOut(dto.transactionIds, profile.id);
  }

  @Post('wallets')
  create(@Body() dto: CreateWalletDto, @CurrentProfile() profile: Profile) {
    return this.cash.create(dto, profile.id);
  }

  @Put('wallets/:id')
  update(
    @Param('id') id: string,
    @Body() dto: WalletDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.cash.update(id, dto, profile.id);
  }

  @Delete('wallets/:id')
  remove(@Param('id') id: string, @CurrentProfile() profile: Profile) {
    return this.cash.remove(id, profile.id);
  }

  @Post('wallets/:id/withdrawals')
  put(
    @Param('id') id: string,
    @Body() dto: WithdrawalsDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.cash.put(id, dto.transactionIds, profile.id);
  }

  @Post('wallets/:id/spent')
  spend(
    @Param('id') id: string,
    @Body() dto: SpentOnDayDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.cash.spend(id, dto, profile.id);
  }

  @Post('wallets/:id/lots/:lotId')
  explain(
    @Param('id') id: string,
    @Param('lotId') lotId: string,
    @Body() dto: ExplainDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.cash.explain(id, lotId, dto.parts, profile.id);
  }

  @Put('wallets/:id/count')
  count(
    @Param('id') id: string,
    @Body() dto: CountDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.cash.count(id, dto, profile.id);
  }

  @Delete('wallets/:id/count/:day')
  removeCount(
    @Param('id') id: string,
    @Param('day') day: string,
    @CurrentProfile() profile: Profile,
  ) {
    return this.cash.removeCount(id, day, profile.id);
  }
}
