import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsNumber, IsOptional,
  IsString, IsUUID, Length, Max, MaxLength, Min } from 'class-validator';
import { ServicesInput } from './booking.inputs.js';

export class JoinQueueInput extends ServicesInput {
  @ApiProperty({ format: 'uuid' }) @IsUUID('4')
  requestId!: string;
}

export class WalkInInput extends JoinQueueInput {
  @ApiPropertyOptional({ maxLength: 120 }) @IsOptional() @IsString() @MaxLength(120)
  customerName?: string;

  @ApiPropertyOptional({ maxLength: 32 }) @IsOptional() @IsString() @MaxLength(32)
  phone?: string;
}

export class QueueUpdateInput extends ServicesInput {
  @ApiPropertyOptional({ maxLength: 120 }) @IsOptional() @IsString() @MaxLength(120)
  customerName?: string;
}

export class WalkInLookupInput {
  @ApiProperty() @IsString() @Length(1,32)
  phone!: string;
}

export class QueueBarberInput {
  @ApiPropertyOptional({ format: 'uuid', nullable: true }) @IsOptional() @IsUUID('4')
  barberId?: string | null;
}

export class QueueActionInput extends QueueBarberInput {
  @ApiPropertyOptional({ description: 'Override next-appointment overlap warning when manually seating a walk-in' })
  @IsOptional() @IsBoolean()
  force?: boolean;
}

export class QueueReorderInput {
  @ApiProperty({ type: [String] }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ArrayUnique() @IsUUID('4', { each: true })
  entryIds!: string[];
}

export class QueueFlagInput {
  @ApiProperty() @IsBoolean()
  flagged!: boolean;
}

export class CompleteVisitInput {
  @ApiPropertyOptional({ minimum: 0 }) @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(10000000)
  amountLkr?: number;

  @ApiPropertyOptional({ minimum: 0 }) @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(1000000)
  tipLkr?: number;

  @ApiPropertyOptional({ enum: ['CASH', 'CARD', 'TRANSFER'] }) @IsOptional() @IsIn(['CASH','CARD','TRANSFER'])
  method?: 'CASH' | 'CARD' | 'TRANSFER';

  @ApiPropertyOptional({ maxLength: 240 }) @IsOptional() @IsString() @MaxLength(240)
  adjustmentReason?: string;
}
