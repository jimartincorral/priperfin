import { Module } from '@nestjs/common';
import { BudgetsModule } from '../budgets/budgets.module';
import { InvestmentsModule } from '../investments/investments.module';
import { MonthlyBalancesModule } from '../monthly-balances/monthly-balances.module';
import { ReportsModule } from '../reports/reports.module';
import { NetWorthService } from './net-worth.service';
import { SpendingTrendsService } from './spending-trends.service';
import { TrendsController } from './trends.controller';

@Module({
  imports: [
    BudgetsModule,
    InvestmentsModule,
    MonthlyBalancesModule,
    ReportsModule,
  ],
  controllers: [TrendsController],
  providers: [NetWorthService, SpendingTrendsService],
  exports: [NetWorthService],
})
export class TrendsModule {}
