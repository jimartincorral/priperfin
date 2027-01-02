import { IsString, MaxLength } from 'class-validator';

export class UpdateSettingDto {
  /** A figure, a currency or a choice; all of them are kept as text. */
  @IsString()
  @MaxLength(200)
  value: string;
}
