import { IsString } from 'class-validator';

export class DeleteProfileDto {
  @IsString()
  pin: string;
}
