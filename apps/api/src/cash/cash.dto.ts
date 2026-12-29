import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONEY = { maxDecimalPlaces: 2 };

export class WalletDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  name: string;

  /** The accounts whose withdrawals go into it. */
  @IsArray()
  @IsString({ each: true })
  accountIds: string[];

  /** For what is not explained, when the withdrawal has no category. */
  @IsOptional()
  @IsString()
  categoryId?: string | null;
}

export class CreateWalletDto extends WalletDto {
  /** Withdrawals from this day on go in. */
  @Matches(DAY)
  from: string;
}

export class SpentDto {
  @IsNumber(MONEY)
  @IsPositive()
  @Max(1_000_000)
  amount: number;

  @IsOptional()
  @IsString()
  categoryId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  description?: string;
}

export class SpentOnDayDto extends SpentDto {
  @Matches(DAY)
  day: string;
}

export class ExplainDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => SpentDto)
  parts: SpentDto[];
}

export class CountDto {
  @Matches(DAY)
  day: string;

  @IsNumber(MONEY)
  @Min(0)
  @Max(1_000_000)
  amount: number;
}

export class WithdrawalsDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(2000)
  @IsString({ each: true })
  transactionIds: string[];
}

export class SearchDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}
