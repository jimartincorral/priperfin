import {
  Controller,
  Get,
  Query,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { CurrentProfile } from '../auth/decorators/current-profile.decorator';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard';
import { Profile } from '../generated/client';
import { SearchTransactionsDto } from './search-transactions.dto';
import { TransactionSearchService } from './transaction-search.service';

@Controller('transactions/search')
@UseGuards(SessionAuthGuard)
export class TransactionSearchController {
  constructor(private readonly transactionSearch: TransactionSearchService) {}

  @Get()
  @UsePipes(new ValidationPipe({ transform: true }))
  find(
    @Query() query: SearchTransactionsDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.transactionSearch.find(query, profile.id);
  }
}
