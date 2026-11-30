import {
  IsString,
  IsNotEmpty,
  MinLength,
  MaxLength,
  Matches,
} from 'class-validator';

/** Choosing a new PIN for a profile whose reset is pending. */
export class CompletePinResetDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @MinLength(4)
  @MaxLength(6)
  @Matches(/^\d+$/, {
    message: 'PIN must contain only digits',
  })
  newPin: string;
}

/** Starting a reset from the desktop app's menu. */
export class RequirePinResetDto {
  @IsString()
  @IsNotEmpty()
  name: string;
}
