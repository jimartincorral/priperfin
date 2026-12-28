import { Module } from '@nestjs/common';
import { BudgetsModule } from '../budgets/budgets.module';
import { InvestmentsModule } from '../investments/investments.module';
import { PrismaModule } from '../prisma/prisma.module';
import { RulesModule } from '../rules/rules.module';
import { SuggestionsController } from './suggestions.controller';
import { SuggestionsService } from './suggestions.service';

@Module({
  imports: [PrismaModule, BudgetsModule, InvestmentsModule, RulesModule],
  controllers: [SuggestionsController],
  providers: [SuggestionsService],
  exports: [SuggestionsService],
})
export class SuggestionsModule {}
