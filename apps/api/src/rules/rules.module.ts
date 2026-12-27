import { Module } from '@nestjs/common';
import { RulesService } from './rules.service';
import { RulesController } from './rules.controller';
import { PrismaService } from '../prisma/prisma.service';
import { RuleEvaluatorService } from './rule-evaluator.service';

@Module({
  controllers: [RulesController],
  providers: [RulesService, PrismaService, RuleEvaluatorService],
  exports: [RulesService, RuleEvaluatorService],
})
export class RulesModule {}
