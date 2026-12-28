import { Module } from '@nestjs/common';
import { BudgetsModule } from '../budgets/budgets.module';
import { AssetsModule } from '../assets/assets.module';
import { InvestmentsModule } from '../investments/investments.module';
import { LoansModule } from '../loans/loans.module';
import { MonthlyBalancesModule } from '../monthly-balances/monthly-balances.module';
import { ReportsModule } from '../reports/reports.module';
import { NetWorthService } from './net-worth.service';
import { SpendingTrendsService } from './spending-trends.service';
import { TrendsController } from './trends.controller';

@Module({
  imports: [
    AssetsModule,
    BudgetsModule,
    InvestmentsModule,
    LoansModule,
    MonthlyBalancesModule,
    ReportsModule,
  ],
  controllers: [TrendsController],
  providers: [NetWorthService, SpendingTrendsService],
  exports: [NetWorthService],
})
export class TrendsModule {}
