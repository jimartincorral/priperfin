import { Module } from '@nestjs/common';
import { AssetsModule } from '../assets/assets.module';
import { BudgetsModule } from '../budgets/budgets.module';
import { CashModule } from '../cash/cash.module';
import { InvestmentsModule } from '../investments/investments.module';
import { LoansModule } from '../loans/loans.module';
import { PrismaModule } from '../prisma/prisma.module';
import { RecurringModule } from '../recurring/recurring.module';
import { RulesModule } from '../rules/rules.module';
import { SavingsGoalsModule } from '../savings-goals/savings-goals.module';
import { SuggestionsController } from './suggestions.controller';
import { SuggestionsService } from './suggestions.service';

@Module({
  imports: [
    PrismaModule,
    AssetsModule,
    BudgetsModule,
    CashModule,
    InvestmentsModule,
    LoansModule,
    RecurringModule,
    RulesModule,
    SavingsGoalsModule,
  ],
  controllers: [SuggestionsController],
  providers: [SuggestionsService],
  exports: [SuggestionsService],
})
export class SuggestionsModule {}
