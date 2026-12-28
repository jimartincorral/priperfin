import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  ValidateNested,
} from 'class-validator';

/** Everything that counts as savings from now on; empty: type the total in. */
export class SavingsSourcesDto {
  @IsArray()
  @IsString({ each: true })
  accountIds: string[];

  @IsArray()
  @IsString({ each: true })
  investmentIds: string[];
}

export class GoalAmountDto {
  @IsString()
  goalId: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount: number;
}

export class AssignSavingsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => GoalAmountDto)
  amounts: GoalAmountDto[];

  /** Takes the same amounts out again. */
  @IsOptional()
  @IsBoolean()
  undo?: boolean;
}
