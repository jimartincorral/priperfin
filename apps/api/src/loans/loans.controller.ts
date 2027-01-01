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
import { LoansService } from './loans.service';
import {
  LoanChangeDto,
  LoanDto,
  LoanPaymentsDto,
  RepaymentAnswerDto,
  SearchLoanPaymentsDto,
} from './loans.dto';

/** Mortgages and other loans with a monthly payment. */
@Controller('loans')
@UseGuards(SessionAuthGuard)
@UseInterceptors(UntilChangedInterceptor, PayeeTitlesInterceptor)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class LoansController {
  constructor(private readonly loans: LoansService) {}

  @Get()
  findAll(@CurrentProfile() profile: Profile) {
    return this.loans.findAll(profile.id);
  }

  @Post()
  create(@Body() dto: LoanDto, @CurrentProfile() profile: Profile) {
    return this.loans.create(dto, profile.id);
  }

  @Put(':id')
  update(
    @Param('id') id: string,
    @Body() dto: LoanDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.loans.update(id, dto, profile.id);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @CurrentProfile() profile: Profile) {
    return this.loans.remove(id, profile.id);
  }

  @Put(':id/changes')
  setChange(
    @Param('id') id: string,
    @Body() dto: LoanChangeDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.loans.setChange(id, dto, profile.id);
  }

  @Delete(':id/changes/:changeId')
  removeChange(
    @Param('id') id: string,
    @Param('changeId') changeId: string,
    @CurrentProfile() profile: Profile,
  ) {
    return this.loans.removeChange(id, changeId, profile.id);
  }

  @Get(':id/payments')
  searchPayments(
    @Param('id') id: string,
    @Query() query: SearchLoanPaymentsDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.loans.searchPayments(id, profile.id, query.search);
  }

  @Post(':id/payments')
  addPayments(
    @Param('id') id: string,
    @Body() dto: LoanPaymentsDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.loans.addPayments(id, dto.transactionIds, profile.id);
  }

  @Post(':id/payments/dismiss')
  dismissPayments(
    @Param('id') id: string,
    @Body() dto: LoanPaymentsDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.loans.dismissPayments(id, dto.transactionIds, profile.id);
  }

  /** The answer to one of a loan's `questions`; also to change it later. */
  @Put(':id/repayments/:repaymentId')
  answer(
    @Param('id') id: string,
    @Param('repaymentId') repaymentId: string,
    @Body() dto: RepaymentAnswerDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.loans.answer(id, repaymentId, dto.answer, profile.id);
  }

  @Delete(':id/payments/:transactionId')
  removePayment(
    @Param('id') id: string,
    @Param('transactionId') transactionId: string,
    @CurrentProfile() profile: Profile,
  ) {
    return this.loans.removePayment(id, transactionId, profile.id);
  }
}
