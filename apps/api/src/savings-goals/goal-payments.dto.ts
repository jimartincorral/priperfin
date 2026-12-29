import { IsBoolean, IsNotEmpty, IsOptional, IsString } from 'class-validator';

/** One of the two: what the goal saves for. */
export class FollowDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  loanId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  recurringId?: string;
}

export class PaidDto {
  /** The payment that was found; without one, only a loan that has ended. */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  paymentId?: string;

  /** False: other money paid it, so the savings stay. */
  @IsOptional()
  @IsBoolean()
  fromSavings?: boolean;
}
