import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { GetReportsDto } from '../reports/dto/get-reports.dto';

/** What tells the payments of a name. */
export class RecogniseDto {
  /** Words that are in the bank's text. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  words?: string[];

  /** The other party's bank accounts. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  ibans?: string[];
}

export class PreviewPayeeDto extends RecogniseDto {
  /** The name that is being changed. */
  @IsOptional()
  @IsString()
  id?: string;
}

export class SavePayeeDto extends RecogniseDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name: string;

  /** Null: none, or no longer any. */
  @IsOptional()
  @IsString()
  categoryId?: string | null;

  /** Also give the category to its payments that have none. */
  @IsOptional()
  @IsBoolean()
  categorise?: boolean;
}

export class PayeeSpendingDto extends GetReportsDto {}

/** One of the two: a name the user gave, or one that is only shown. */
export class PayeeDetailsDto {
  @IsOptional()
  @IsString()
  id?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  key?: string;
}

export class ProposePayeeDto {
  @IsString()
  @IsNotEmpty()
  transactionId: string;
}
