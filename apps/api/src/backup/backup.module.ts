import { Module } from '@nestjs/common';
import { BackupService } from './backup.service';
import { AutoBackupService } from './auto-backup.service';
import { BackupController } from './backup.controller';
import { LoansModule } from '../loans/loans.module';
import { PrismaModule } from '../prisma/prisma.module'; // Assuming PrismaModule is needed for DB access

@Module({
  imports: [PrismaModule, LoansModule],
  providers: [BackupService, AutoBackupService],
  controllers: [BackupController],
  exports: [BackupService],
})
export class BackupModule {}
