import { Module } from '@nestjs/common';
import { LoansModule } from '../loans/loans.module';
import { RecurringModule } from '../recurring/recurring.module';
import { AssetCostsController } from './asset-costs.controller';
import { AssetCostsService } from './asset-costs.service';
import { AssetsController } from './assets.controller';
import { AssetsService } from './assets.service';
import { CarComparisonService } from './car-comparison.service';

@Module({
  imports: [LoansModule, RecurringModule],
  controllers: [AssetCostsController, AssetsController],
  providers: [AssetsService, AssetCostsService, CarComparisonService],
  exports: [AssetsService, AssetCostsService],
})
export class AssetsModule {}
