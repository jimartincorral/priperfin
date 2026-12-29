import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';

/** One suggestion to accept, with what the user changed about it. */
export class AcceptItemDto {
  @IsString()
  @IsNotEmpty()
  key: string;

  /** Categories: only these of its transactions. */
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  transactionIds?: string[];

  /** New categories and rules. */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  icon?: string;

  /** Budgets: the month it applies from. */
  @IsOptional()
  @IsIn(['this', 'next'])
  from?: 'this' | 'next';

  /** Early repayments: what it changed. */
  @IsOptional()
  @IsIn(['SOONER', 'LOWER'])
  repayment?: 'SOONER' | 'LOWER';

  /** Goals whose payment was made: false when other money paid it. */
  @IsOptional()
  @IsBoolean()
  fromSavings?: boolean;
}

export class AcceptSuggestionsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => AcceptItemDto)
  items: AcceptItemDto[];
}

export class DismissSuggestionDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  key: string;

  /** Takes an earlier "no" back. */
  @IsOptional()
  @IsBoolean()
  undo?: boolean;
}

export class CategorisedDto {
  @IsString()
  categoryId: string;

  @IsArray()
  @IsString({ each: true })
  transactionIds: string[];
}

export class UndoCategoriesDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20000)
  @ValidateNested({ each: true })
  @Type(() => CategorisedDto)
  categorised: CategorisedDto[];
}

export class SimilarDto {
  @IsString()
  @IsNotEmpty()
  transactionId: string;
}

export class SuggestCategoryDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  description: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  amount?: number;
}
