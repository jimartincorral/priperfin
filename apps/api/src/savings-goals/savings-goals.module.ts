import { Module } from '@nestjs/common';
import { LoansModule } from '../loans/loans.module';
import { RecurringModule } from '../recurring/recurring.module';
import { TrendsModule } from '../trends/trends.module';
import { CushionCostsService } from './cushion-costs.service';
import { CushionController } from './cushion.controller';
import { CushionService } from './cushion.service';
import { GoalPaymentsController } from './goal-payments.controller';
import { GoalPaymentsService } from './goal-payments.service';
import { SavingsGoalsService } from './savings-goals.service';
import { SavingsGoalsController } from './savings-goals.controller';
import { SavingsPaceService } from './savings-pace.service';
import { SavingsPotController } from './savings-pot.controller';
import { SavingsPotService } from './savings-pot.service';

@Module({
  imports: [LoansModule, RecurringModule, TrendsModule],
  providers: [
    CushionCostsService,
    CushionService,
    GoalPaymentsService,
    SavingsGoalsService,
    SavingsPaceService,
    SavingsPotService,
  ],
  exports: [GoalPaymentsService, SavingsGoalsService, SavingsPotService],
  controllers: [
    CushionController,
    SavingsPotController,
    GoalPaymentsController,
    SavingsGoalsController,
  ],
})
export class SavingsGoalsModule {}
