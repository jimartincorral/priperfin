import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { EarlyRepayment } from '../generated/client';

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const given = (_: unknown, value: unknown) =>
  value !== null && value !== undefined;

/** 50 years: longer than any loan to a person. */
const MAX_MONTHS = 600;

export class LoanDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name: string;

  /** What it paid for. */
  @ValidateIf(given)
  @IsString()
  assetId?: string | null;

  /** Owed one month before the first payment. */
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount: number;

  @Matches(DAY, { message: 'firstPayment must be YYYY-MM-DD' })
  firstPayment: string;

  @IsInt()
  @Min(1)
  @Max(MAX_MONTHS)
  months: number;

  /** Per cent a year. */
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @Max(50)
  rate: number;

  /** The last of those payments, when it is a larger one. */
  @ValidateIf(given)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  finalPayment?: number | null;

  /** Variable rate: months between reviews. */
  @ValidateIf(given)
  @IsInt()
  @Min(1)
  @Max(120)
  reviewMonths?: number | null;

  @ValidateIf(given)
  @Matches(DAY, { message: 'firstReview must be YYYY-MM-DD' })
  firstReview?: string | null;

  @IsOptional()
  @IsBoolean()
  followPayments?: boolean;
}

export class LoanChangeDto {
  @Matches(DAY, { message: 'day must be YYYY-MM-DD' })
  day: string;

  @IsIn(['RATE', 'EXTRA', 'BALANCE'])
  kind: 'RATE' | 'EXTRA' | 'BALANCE';

  /** RATE: per cent a year. */
  @ValidateIf((c: LoanChangeDto) => c.kind === 'RATE')
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @Max(50)
  rate?: number;

  /** EXTRA: what was repaid. BALANCE: what is owed. */
  @ValidateIf((c: LoanChangeDto) => c.kind !== 'RATE')
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  amount?: number;

  /** EXTRA: ends sooner instead of lowering the payment. */
  @IsOptional()
  @IsBoolean()
  shorter?: boolean;

  /** BALANCE: how many payments are left. */
  @ValidateIf(given)
  @IsInt()
  @Min(1)
  @Max(MAX_MONTHS)
  months?: number | null;
}

export class LoanPaymentsDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(600)
  @IsString({ each: true })
  transactionIds: string[];
}

export class RepaymentAnswerDto {
  /** What an early repayment changed, or NO: it is not one. Null: undecided. */
  @ValidateIf((_: unknown, value: unknown) => value !== null)
  @IsIn(Object.values(EarlyRepayment))
  answer: EarlyRepayment | null;
}

export class SearchLoanPaymentsDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}
