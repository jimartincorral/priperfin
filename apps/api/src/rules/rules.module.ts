import { Module } from '@nestjs/common';
import { RulesService } from './rules.service';
import { RulesController } from './rules.controller';
import { PrismaService } from '../prisma/prisma.service';
import { DivisionsService } from './divisions.service';
import { RuleEvaluatorService } from './rule-evaluator.service';

@Module({
  controllers: [RulesController],
  providers: [
    RulesService,
    DivisionsService,
    PrismaService,
    RuleEvaluatorService,
  ],
  exports: [RulesService, DivisionsService, RuleEvaluatorService],
})
export class RulesModule {}
