import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { ReportsModule } from '../reports/reports.module';
import { SavingsGoalsModule } from '../savings-goals/savings-goals.module';
import { BankSyncModule } from '../bank-sync/bank-sync.module';
import { RecurringModule } from '../recurring/recurring.module';
import { BudgetsModule } from '../budgets/budgets.module';
import { TrendsModule } from '../trends/trends.module';
import { SuggestionsModule } from '../suggestions/suggestions.module';
import { HaController } from './ha.controller';
import { HaSummaryService } from './ha-summary.service';

@Module({
  imports: [
    PrismaModule,
    ReportsModule,
    SavingsGoalsModule,
    BankSyncModule,
    RecurringModule,
    BudgetsModule,
    SuggestionsModule,
    TrendsModule,
  ],
  controllers: [HaController],
  providers: [HaSummaryService],
  exports: [HaSummaryService],
})
export class HaModule {}
