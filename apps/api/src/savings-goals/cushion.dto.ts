import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/** Every essential category, each one on its own. */
export class EssentialsDto {
  @IsArray()
  @ArrayMaxSize(1000)
  @IsString({ each: true })
  categoryIds: string[];
}

/** How many months the goal is for, of all spending or only the essentials. */
export class CushionGoalDto {
  @IsInt()
  @Min(1)
  @Max(60)
  months: number;

  @IsBoolean()
  essential: boolean;

  /** A goal there already is, to use for it. */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  goalId?: string;

  /** What a new one is called. */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name?: string;
}
