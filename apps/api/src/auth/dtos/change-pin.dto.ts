import { IsNotEmpty, IsString } from 'class-validator';

export class ChangePinDto {
  @IsString()
  @IsNotEmpty()
  oldPin: string;

  /** AuthService says what it has to be like. */
  @IsString()
  newPin: string;
}
