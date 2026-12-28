import { Module } from '@nestjs/common';
import { TransactionsService } from './transactions.service';
import { TransactionsController } from './transactions.controller';
import { LoansModule } from '../loans/loans.module';
import { RulesModule } from '../rules/rules.module';

@Module({
  imports: [LoansModule, RulesModule],
  providers: [TransactionsService],
  controllers: [TransactionsController],
  exports: [TransactionsService],
})
export class TransactionsModule {}
