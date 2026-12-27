import {
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { BUDGET_PERIODS, BudgetPeriod, MONTH_PATTERN } from './budget-engine';

export class SetBudgetDto {
  /** Per month or per year. Null or 0 removes the budget. */
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1e9)
  amount: number | null;

  @IsIn(BUDGET_PERIODS)
  period: BudgetPeriod;

  /** Carry what is left, or overspent, into the next month. Monthly only. */
  @IsBoolean()
  rollover: boolean;

  /** The first month it applies to (YYYY-MM). Earlier months keep theirs. */
  @Matches(MONTH_PATTERN, { message: 'month must be YYYY-MM' })
  month: string;

  /** Give the amount and period to every earlier month as well. */
  @IsOptional()
  @IsBoolean()
  allMonths?: boolean;
}

export class RestartRolloverDto {
  /** The month that starts again with only its own budget (YYYY-MM). */
  @Matches(MONTH_PATTERN, { message: 'month must be YYYY-MM' })
  month: string;
}
