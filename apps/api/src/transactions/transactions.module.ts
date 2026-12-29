import { Module } from '@nestjs/common';
import { TransactionSearchController } from './transaction-search.controller';
import { TransactionSearchService } from './transaction-search.service';
import { TransactionsService } from './transactions.service';
import { TransactionsController } from './transactions.controller';
import { LoansModule } from '../loans/loans.module';
import { RulesModule } from '../rules/rules.module';

@Module({
  imports: [LoansModule, RulesModule],
  providers: [TransactionsService, TransactionSearchService],
  // The search first: /transactions/:id would take its route
  controllers: [TransactionSearchController, TransactionsController],
  exports: [TransactionsService],
})
export class TransactionsModule {}
