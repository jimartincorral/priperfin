import { ArrayMaxSize, IsArray, IsString } from 'class-validator';

export class ReorderRulesDto {
  /** All of them, the one that goes first at the start. */
  @IsArray()
  @ArrayMaxSize(5000)
  @IsString({ each: true })
  ruleIds: string[];
}
