import { Global, Module } from '@nestjs/common';
import { ReportsModule } from '../reports/reports.module';
import { PayeeFiguresService } from './payee-figures.service';
import { PayeesController } from './payees.controller';
import { PayeesService } from './payees.service';

/** Global, because payments are shown on nearly every screen. */
@Global()
@Module({
  imports: [ReportsModule],
  controllers: [PayeesController],
  providers: [PayeesService, PayeeFiguresService],
  exports: [PayeesService],
})
export class PayeesModule {}
