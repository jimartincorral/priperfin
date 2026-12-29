import { ArrayMaxSize, ArrayMinSize, IsArray, IsString } from 'class-validator';

export class DivideDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20000)
  @IsString({ each: true })
  transactionIds: string[];
}
