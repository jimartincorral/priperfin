import { IsNumber, IsOptional, IsString, Matches } from 'class-validator';

export class MonthlyBalanceDto {
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'month must be YYYY-MM' })
  month: string;

  @IsNumber()
  balance: number;

  @IsOptional()
  @IsString()
  accountId?: string | null;
}
