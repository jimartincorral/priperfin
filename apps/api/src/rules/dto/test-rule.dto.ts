import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { IsRuleConditions } from './is-rule-conditions';

export class TestRuleDto {
  @IsRuleConditions()
  conditionsJson: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  limit?: number;
}
