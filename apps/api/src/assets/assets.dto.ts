import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class AssetValueDto {
  @Matches(DAY, { message: 'day must be YYYY-MM-DD' })
  day: string;

  /** 0 when it was sold. */
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  value: number;
}

export class SetAssetValueDto extends AssetValueDto {
  /** Corrects the value of this day instead of adding one. */
  @IsOptional()
  @Matches(DAY, { message: 'was must be YYYY-MM-DD' })
  was?: string;
}

export class AssetDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name: string;

  @IsIn(['HOME', 'CAR', 'OTHER'])
  kind: 'HOME' | 'CAR' | 'OTHER';

  /** Per cent a year; negative when it loses value. */
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(-90)
  @Max(50)
  yearlyChange?: number | null;
}

export class CreateAssetDto extends AssetDto {
  /** What it was worth the day it became the user's, or is worth now. */
  @ValidateNested()
  @Type(() => AssetValueDto)
  worth: AssetValueDto;
}
