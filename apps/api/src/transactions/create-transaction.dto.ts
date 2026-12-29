import {
  IsBoolean,
  IsString,
  IsNumber,
  IsOptional,
  IsDateString,
  IsUUID,
} from 'class-validator';

/**
 * The nullable IDs below take null or a missing field as "none"; any value that
 * is sent must be a UUID.
 */
export class CreateTransactionDto {
  @IsDateString()
  date: string;

  @IsNumber()
  amount: number;

  @IsString()
  description: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsUUID()
  categoryId?: string | null;

  @IsOptional()
  @IsUUID()
  costObjectId?: string | null;

  @IsOptional()
  @IsUUID()
  accountId?: string | null;

  @IsOptional()
  @IsString()
  externalId?: string;

  @IsOptional()
  isTransfer?: boolean;

  @IsOptional()
  @IsString()
  transferId?: string | null;

  @IsOptional()
  @IsUUID()
  transferAccountId?: string | null;

  /** Says nothing about a usual month. For all parts of a split payment. */
  @IsOptional()
  @IsBoolean()
  exceptional?: boolean;
}
