import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsNumber,
  Min,
} from 'class-validator';
import { CategoryType } from '../generated/client';

export class CreateCategoryDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsOptional()
  @IsString()
  // Color is optional now
  color?: string;

  @IsString()
  @IsNotEmpty()
  icon: string;

  /**
   * Changed on an existing category, it applies from this month on. PUT
   * /budgets/:id also takes the period, rollover and the month it starts.
   */
  @IsOptional()
  @IsNumber()
  @Min(0)
  budget?: number | null;

  @IsOptional()
  @IsEnum(CategoryType)
  type?: CategoryType;

  @IsOptional()
  @IsString()
  parentId?: string;
}
