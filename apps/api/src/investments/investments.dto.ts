import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ArrayMaxSize,
  ArrayNotEmpty,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class InvestmentValueDto {
  @Matches(DAY, { message: 'day must be YYYY-MM-DD' })
  day: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  value: number;
}

export class InvestmentDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name: string;

  /** Own money put in that no transaction shows. */
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  openingAmount?: number;

  @ValidateIf((_, value) => value !== null && value !== undefined)
  @Matches(DAY, { message: 'openingDay must be YYYY-MM-DD' })
  openingDay?: string | null;
}

export class CreateInvestmentDto extends InvestmentDto {
  /** What it is worth today, if known. */
  @IsOptional()
  @ValidateNested()
  @Type(() => InvestmentValueDto)
  worth?: InvestmentValueDto;
}

export class InvestmentPaymentsDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  transactionIds: string[];
}

export class SearchPaymentsDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}
