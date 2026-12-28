import { Module } from '@nestjs/common';
import { TrendsModule } from '../trends/trends.module';
import { SavingsGoalsService } from './savings-goals.service';
import { SavingsGoalsController } from './savings-goals.controller';
import { SavingsPotController } from './savings-pot.controller';
import { SavingsPotService } from './savings-pot.service';

@Module({
  imports: [TrendsModule],
  providers: [SavingsGoalsService, SavingsPotService],
  exports: [SavingsGoalsService, SavingsPotService],
  controllers: [SavingsPotController, SavingsGoalsController],
})
export class SavingsGoalsModule {}
