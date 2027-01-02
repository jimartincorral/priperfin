import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class CreateProfileDto {
  /** Any letters: a name can be José. */
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  /** AuthService says what it has to be like. */
  @IsString()
  pin: string;
}
