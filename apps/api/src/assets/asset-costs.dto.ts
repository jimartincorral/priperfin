import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** Everything that is a cost of it, each one on its own. */
export class AssetCostsDto {
  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  categoryIds: string[];

  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  recurringIds: string[];

  /** Those of the categories that are fuel. */
  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  fuelIds: string[];
}

/** What one payment is a cost of, whatever its category and bill say. */
export class PaymentCostDto {
  /** Null: of what its bill or category says, or of nothing with `leftOut`. */
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @IsNotEmpty()
  assetId: string | null;

  @IsBoolean()
  leftOut: boolean;
}

export class ReadingDto {
  @Matches(DAY, { message: 'day must be YYYY-MM-DD' })
  day: string;

  @IsInt()
  @Min(0)
  @Max(5_000_000)
  km: number;

  /** Corrects the reading of this day instead of adding one. */
  @IsOptional()
  @Matches(DAY, { message: 'was must be YYYY-MM-DD' })
  was?: string;
}
