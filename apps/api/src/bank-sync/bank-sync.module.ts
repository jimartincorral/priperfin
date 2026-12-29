import { Module } from '@nestjs/common';
import { BankSyncService } from './bank-sync.service';
import { BankSyncController } from './bank-sync.controller';
import { EnableBankingService } from './enable-banking.service';
import { BankCredentialsService } from './bank-credentials.service';
import { BankCheckController } from './bank-check.controller';
import { BankCheckService } from './bank-check.service';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { TransactionsModule } from '../transactions/transactions.module';

@Module({
  imports: [PrismaModule, AuthModule, TransactionsModule],
  controllers: [BankSyncController, BankCheckController],
  providers: [
    BankSyncService,
    EnableBankingService,
    BankCredentialsService,
    BankCheckService,
  ],
  exports: [BankSyncService, EnableBankingService],
})
export class BankSyncModule {}
