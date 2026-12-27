import {
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { CADENCES, Cadence } from './recurring-engine';

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export class CreateRecurringDto {
  @IsString()
  @Length(1, 100)
  name: string;

  @IsIn(CADENCES)
  cadence: Cadence;

  /** What it costs each time: always positive. */
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(1e9)
  amount: number;

  @IsOptional()
  @IsBoolean()
  amountVaries?: boolean;

  /** One of its due dates (YYYY-MM-DD), usually the next or the last one. */
  @Matches(DAY, { message: 'anchorDate must be YYYY-MM-DD' })
  anchorDate: string;

  /** Words its transactions' description contains. Defaults to the name. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  matchText?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  matchIban?: string | null;
}

export class UpdateRecurringDto {
  @IsOptional()
  @IsString()
  @Length(1, 100)
  name?: string;

  @IsOptional()
  @IsIn(CADENCES)
  cadence?: Cadence;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(1e9)
  amount?: number;

  @IsOptional()
  @IsBoolean()
  amountVaries?: boolean;

  @IsOptional()
  @Matches(DAY, { message: 'anchorDate must be YYYY-MM-DD' })
  anchorDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  matchText?: string;

  /** ENDED once the user cancels it; ACTIVE to take it up again. */
  @IsOptional()
  @IsIn(['ACTIVE', 'ENDED'])
  status?: 'ACTIVE' | 'ENDED';
}
