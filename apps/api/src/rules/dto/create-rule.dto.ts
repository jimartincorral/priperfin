import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Max,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { RuleMode, RulePartKind } from '../../generated/client';
import { MOST_PARTS } from '../division';
import { IsRuleConditions } from './is-rule-conditions';

/** One part of the payments a rule divides. */
export class RulePartDto {
  @IsEnum(RulePartKind)
  kind: RulePartKind;

  /** Money for AMOUNT and per cent for PERCENT, both positive. */
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @Max(100_000_000)
  value?: number | null;

  @IsOptional()
  @IsString()
  categoryId?: string | null;

  @IsOptional()
  @IsString()
  costObjectId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  description?: string | null;
}

export class CreateRuleDto {
  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsInt()
  priority?: number;

  @IsOptional()
  @IsString()
  categoryId?: string | null;

  @IsEnum(RuleMode)
  mode: RuleMode;

  @IsRuleConditions()
  conditionsJson: string;

  /** With parts it divides payments instead of giving them a category. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MOST_PARTS)
  @ValidateNested({ each: true })
  @Type(() => RulePartDto)
  parts?: RulePartDto[] | null;
}
