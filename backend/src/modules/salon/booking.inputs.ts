import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsIn, IsISO8601, IsOptional, IsUUID, Matches, ValidateIf } from 'class-validator';

export class ServicesInput {
  @ApiProperty({ type: 'array', items: { type: 'string', format: 'uuid' }, minItems: 1, maxItems: 10, uniqueItems: true })
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(10) @ArrayUnique() @IsUUID('4', { each: true })
  serviceIds!: string[];

  @ApiPropertyOptional({ type: String, format: 'uuid' })
  @IsOptional() @IsUUID('4')
  barberId?: string;
}

export class BookingInput extends ServicesInput {
  @ApiProperty({ type: String, format: 'date-time' })
  @IsISO8601({ strict: true }) @Matches(/(?:Z|[+-]\d\d:\d\d)$/)
  startAt!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  @IsUUID('4')
  requestId!: string;
}

export class BookingChangeInput {
  @ApiProperty({ enum: ['cancel', 'reschedule', 'accept'] })
  @IsIn(['cancel', 'reschedule', 'accept'])
  action!: 'cancel' | 'reschedule' | 'accept';

  @ApiPropertyOptional({ type: String, format: 'date-time', description: 'Required when rescheduling' })
  @ValidateIf((record: BookingChangeInput) => record.action === 'reschedule' || record.startAt !== undefined)
  @IsISO8601({ strict: true }) @Matches(/(?:Z|[+-]\d\d:\d\d)$/)
  startAt?: string;
}

export class StaffEditBookingInput extends ServicesInput {
  @ApiPropertyOptional({ type: String, format: 'date-time' })
  @IsOptional() @IsISO8601({ strict: true }) @Matches(/(?:Z|[+-]\d\d:\d\d)$/)
  startAt?: string;
}
