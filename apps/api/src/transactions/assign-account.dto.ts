import { ArrayMaxSize, IsArray, IsOptional, IsString } from 'class-validator';

export class AssignAccountDto {
  @IsArray()
  @ArrayMaxSize(50000)
  @IsString({ each: true })
  transactionIds: string[];

  /** Null: none. */
  @IsOptional()
  @IsString()
  accountId?: string | null;
}
