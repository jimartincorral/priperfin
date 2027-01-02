import {
  IsArray,
  IsBoolean,
  IsOptional,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { CreateTransactionDto } from './create-transaction.dto';
import { MergeInstruction } from './merge-instruction.dto';

export class BulkImportDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateTransactionDto)
  transactions: CreateTransactionDto[];

  @IsOptional()
  @IsBoolean()
  force?: boolean;

  /** What was entered by hand and turns out to be one of these. */
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => MergeInstruction)
  mergeInstructions?: MergeInstruction[];
}
