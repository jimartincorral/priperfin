import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
  UseInterceptors,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard';
import { CurrentProfile } from '../auth/decorators/current-profile.decorator';
import { Profile } from '../generated/client';
import { UntilChangedInterceptor } from '../prisma/until-changed.interceptor';
import { GetReportsDto } from '../reports/dto/get-reports.dto';
import { BudgetsService } from './budgets.service';
import { RestartRolloverDto, SetBudgetDto } from './budgets.dto';

const validate = new ValidationPipe({
  transform: true,
  whitelist: true,
  forbidNonWhitelisted: true,
});

/** Category budgets. See budget-engine.ts for how they behave over time. */
@Controller('budgets')
@UseGuards(SessionAuthGuard)
@UseInterceptors(UntilChangedInterceptor)
export class BudgetsController {
  constructor(private readonly budgets: BudgetsService) {}

  /** Takes the same period parameters as the reports. */
  @Get()
  @UsePipes(new ValidationPipe({ transform: true }))
  getReport(@Query() query: GetReportsDto, @CurrentProfile() profile: Profile) {
    return this.budgets.getReport(query, profile.id);
  }

  @Put(':categoryId')
  @UsePipes(validate)
  setBudget(
    @Param('categoryId') categoryId: string,
    @Body() dto: SetBudgetDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.budgets.setBudget(categoryId, dto, profile.id);
  }

  @Post(':categoryId/restart')
  @UsePipes(validate)
  restart(
    @Param('categoryId') categoryId: string,
    @Body() dto: RestartRolloverDto,
    @CurrentProfile() profile: Profile,
  ) {
    return this.budgets.restart(categoryId, dto.month, profile.id);
  }
}
