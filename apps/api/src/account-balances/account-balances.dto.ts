import { IsDateString, IsNumber, IsOptional, IsString } from 'class-validator';

export class AccountBalanceDto {
  @IsDateString()
  asOfDate: string;

  @IsNumber()
  balance: number;

  @IsOptional()
  @IsString()
  accountId?: string | null;

  @IsOptional()
  @IsString()
  notes?: string | null;
}
