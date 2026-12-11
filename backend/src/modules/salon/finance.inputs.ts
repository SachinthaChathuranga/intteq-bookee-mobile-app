import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsDateString, IsIn, IsNumber, IsOptional, IsString, IsUUID,
  Matches, Max, MaxLength, Min } from 'class-validator';

export const expenseCategories = ['TEA','UTILITIES','CLEANING','PRODUCTS','OTHER'] as const;
const isoDay = /^\d{4}-\d{2}-\d{2}$/;

export class DayInput {
  @ApiProperty({ format:'date' }) @IsDateString({ strict:true }) @Matches(isoDay)
  date!: string;
}

export class RangeInput {
  @ApiProperty({ format:'date' }) @IsDateString({ strict:true }) @Matches(isoDay)
  from!: string;

  @ApiProperty({ format:'date' }) @IsDateString({ strict:true }) @Matches(isoDay)
  to!: string;
}

export class AddExpenseInput extends DayInput {
  @ApiProperty({ enum:expenseCategories }) @IsIn(expenseCategories)
  category!: typeof expenseCategories[number];

  @ApiProperty({ minimum:0.01 }) @IsNumber({ maxDecimalPlaces:2 }) @Min(0.01) @Max(10000000)
  amountLkr!: number;

  @ApiPropertyOptional({ maxLength:240 }) @IsOptional() @IsString() @MaxLength(240)
  note?: string;
}

export class OpeningInput extends DayInput {
  @ApiProperty({ minimum:0 }) @IsNumber({ maxDecimalPlaces:2 }) @Min(0) @Max(10000000)
  openingLkr!: number;
}

export class ClosingInput extends DayInput {
  @ApiProperty() @IsNumber({ maxDecimalPlaces:2 }) @Min(-10000000) @Max(10000000)
  closingAdjustmentLkr!: number;
}

export class CashCloseInput extends DayInput {
  @ApiProperty({ minimum:0 }) @IsNumber({ maxDecimalPlaces:2 }) @Min(0) @Max(10000000)
  countedLkr!: number;

  @ApiProperty({ minimum:0 }) @IsNumber({ maxDecimalPlaces:2 }) @Min(0) @Max(10000000)
  carryLkr!: number;
}

export class AdvanceInput {
  @ApiProperty({ format:'uuid' }) @IsUUID('4')
  requestId!: string;

  @ApiProperty({ minimum:0.01 }) @IsNumber({ maxDecimalPlaces:2 }) @Min(0.01) @Max(10000000)
  amountLkr!: number;
}

export class SettlementInput {
  @ApiProperty({ format:'uuid' }) @IsUUID('4')
  requestId!: string;

  @ApiProperty({ type:[String] }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(62) @ArrayUnique()
  @IsDateString({ strict:true }, { each:true }) @Matches(isoDay, { each:true })
  dates!: string[];

  @ApiPropertyOptional({ minimum:0 }) @IsOptional() @IsNumber({ maxDecimalPlaces:2 }) @Min(0) @Max(10000000)
  expectedCashLkr?: number;

  @ApiPropertyOptional({ minimum:0.01, description:'Partial cash payment for one work date' })
  @IsOptional() @IsNumber({ maxDecimalPlaces:2 }) @Min(0.01) @Max(10000000)
  partialLkr?: number;
}

export class SettlementPreviewInput {
  @ApiProperty({ type:[String] }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(366) @ArrayUnique()
  @IsDateString({ strict:true }, { each:true }) @Matches(isoDay, { each:true })
  dates!: string[];
}
