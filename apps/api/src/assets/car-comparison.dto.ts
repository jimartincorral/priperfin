import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

/** Next to their own, so that they fit side by side. */
export const MOST_CARS = 3;
const MOST_MONEY = 10_000_000;

/** Null: the usual figure, which the screen works out. */
const OrUsual = () => ValidateIf((_, value) => value !== null);

/** What one category or bill comes to a year, when it is not as their own. */
export class CarPartDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  key: string;

  /** So that it can be told once their own car no longer has it. */
  @IsString()
  @MaxLength(120)
  name: string;

  @IsNumber()
  @Min(0)
  @Max(MOST_MONEY)
  amount: number;
}

export class CarOfferDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  name: string;

  @IsNumber()
  @Min(1)
  @Max(MOST_MONEY)
  price: number;

  /** Years old when bought; 0: new. */
  @IsInt()
  @Min(0)
  @Max(60)
  age: number;

  /** Taxes and other costs of buying it. */
  @IsNumber()
  @Min(0)
  @Max(MOST_MONEY)
  fees: number;

  /** Of the price; 0: no loan. */
  @IsNumber()
  @Min(0)
  @Max(MOST_MONEY)
  borrowed: number;

  /** Per cent a year. */
  @IsNumber()
  @Min(0)
  @Max(50)
  rate: number;

  @IsInt()
  @Min(0)
  @Max(180)
  months: number;

  /** What the last of those payments is when it is a larger one. */
  @OrUsual()
  @IsNumber()
  @Min(0)
  @Max(MOST_MONEY)
  final: number | null;

  @IsIn(['PETROL', 'DIESEL', 'POWER'])
  energy: 'PETROL' | 'DIESEL' | 'POWER';

  /** Litres or kWh per 100 km. */
  @IsNumber()
  @Min(0)
  @Max(200)
  uses: number;

  /** Of a litre or a kWh. */
  @OrUsual()
  @IsNumber()
  @Min(0)
  @Max(100)
  unitPrice: number | null;

  /** Per cent of its value a year. */
  @OrUsual()
  @IsNumber()
  @Min(0)
  @Max(99)
  loses: number | null;

  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => CarPartDto)
  parts: CarPartDto[];
}

export class CarComparisonDto {
  /** Now, the month of the loan's larger last payment, or another month. */
  @Matches(/^(now|last|\d{4}-(0[1-9]|1[0-2]))$/)
  when: string;

  @IsIn([3, 5, 7, 10])
  years: number;

  @OrUsual()
  @IsNumber()
  @Min(1)
  @Max(500_000)
  kmPerYear: number | null;

  /** What they get for their own car then. */
  @OrUsual()
  @IsNumber()
  @Min(0)
  @Max(MOST_MONEY)
  sellFor: number | null;

  /** Handed back instead of paying the larger last payment. */
  @IsBoolean()
  handBack: boolean;

  /** Per cent of what is owed, for paying off their loan early. */
  @IsNumber()
  @Min(0)
  @Max(20)
  earlyFee: number;

  /** What their own will cost more a year than now. */
  @IsNumber()
  @Min(0)
  @Max(MOST_MONEY)
  repairs: number;

  /** Per cent of its value a year, their own. */
  @OrUsual()
  @IsNumber()
  @Min(0)
  @Max(99)
  loses: number | null;

  @IsArray()
  @ArrayMaxSize(MOST_CARS)
  @ValidateNested({ each: true })
  @Type(() => CarOfferDto)
  cars: CarOfferDto[];
}
