import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
  UseInterceptors,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { PartialType } from '@nestjs/mapped-types';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard';
import { PayeeTitlesInterceptor } from '../payees/payee-titles.interceptor';
import { UntilChangedInterceptor } from '../prisma/until-changed.interceptor';
import { CurrentProfile } from '../auth/decorators/current-profile.decorator';
import { Profile } from '../generated/client';
import { InvestmentsService } from './investments.service';
import {
  CreateInvestmentDto,
  InvestmentDto,
  InvestmentPaymentsDto,
  InvestmentValueDto,
  SearchPaymentsDto,
} from './investments.dto';

class UpdateInvestmentDto extends PartialType(InvestmentDto) {}

/** Funds and the like, whose worth the user types in. */
@Controller('investments')
@UseGuards(SessionAuthGuard)
@UseInterceptors(UntilChangedInterceptor, PayeeTitlesInterceptor)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class InvestmentsController {
  constructor(private readonly investments: InvestmentsService) {}

  @Get()
  findAll(@CurrentProfile() profile: Profile) {
    return this.investments.findAll(profile.id);
  }

  @Post()
  create(@Body() dto: CreateInvestmentDto, @CurrentProfile() profile: Profile) {
    return this.investments.create(dto, profile.id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateInvestmentDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.investments.update(id, dto, profile.id);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @CurrentProfile() profile: Profile) {
    return this.investments.remove(id, profile.id);
  }

  @Put(':id/values')
  setValue(
    @Param('id') id: string,
    @Body() dto: InvestmentValueDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.investments.setValue(id, dto, profile.id);
  }

  @Delete(':id/values/:day')
  removeValue(
    @Param('id') id: string,
    @Param('day') day: string,
    @CurrentProfile() profile: Profile,
  ) {
    return this.investments.removeValue(id, day, profile.id);
  }

  @Get(':id/payments')
  searchPayments(
    @Param('id') id: string,
    @Query() query: SearchPaymentsDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.investments.searchPayments(id, profile.id, query.search);
  }

  @Post(':id/payments')
  addPayments(
    @Param('id') id: string,
    @Body() dto: InvestmentPaymentsDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.investments.addPayments(id, dto.transactionIds, profile.id);
  }

  @Post(':id/payments/dismiss')
  dismissPayments(
    @Param('id') id: string,
    @Body() dto: InvestmentPaymentsDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.investments.dismissPayments(id, dto.transactionIds, profile.id);
  }

  @Delete(':id/payments/:transactionId')
  removePayment(
    @Param('id') id: string,
    @Param('transactionId') transactionId: string,
    @CurrentProfile() profile: Profile,
  ) {
    return this.investments.removePayment(id, transactionId, profile.id);
  }
}
