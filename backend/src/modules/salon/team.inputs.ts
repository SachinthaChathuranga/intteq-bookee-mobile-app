import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsNumber, IsString, IsUUID,
  Length, Matches, Max, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';

export const staffRoles = ['BARBER', 'MANAGER', 'RECEPTIONIST'] as const;
export const commissions = ['PERCENT', 'FIXED', 'DAILY', 'PER_SERVICE_PERCENT'] as const;

export class StaffInput {
  @ApiProperty({ maxLength: 120 }) @IsString() @Length(1, 120) @Matches(/\S/)
  name!: string;

  @ApiPropertyOptional({ type: String, nullable: true }) @ValidateIf((input: StaffInput) => input.identifier != null)
  @IsString() @MaxLength(254)
  identifier?: string | null;

  @ApiProperty({ enum: staffRoles }) @IsIn(staffRoles)
  role!: typeof staffRoles[number];

  @ApiPropertyOptional({ maxLength: 160 }) @ValidateIf((input: StaffInput) => input.specialty !== undefined)
  @IsString() @MaxLength(160)
  specialty?: string;

  @ApiProperty() @IsBoolean()
  hasSmartphone!: boolean;

  @ApiPropertyOptional() @ValidateIf((input: StaffInput) => input.canPerformServices !== undefined) @IsBoolean()
  canPerformServices?: boolean;

  @ApiProperty({ enum: commissions }) @IsIn(commissions)
  commissionType!: typeof commissions[number];

  @ApiProperty({ minimum: 0 }) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(10000000)
  commissionValue!: number;

  @ApiPropertyOptional() @ValidateIf((input: StaffInput) => input.bonusEnabled !== undefined) @IsBoolean()
  bonusEnabled?: boolean;

  @ApiPropertyOptional({ type: [String] }) @ValidateIf((input: StaffInput) => input.branchIds !== undefined)
  @IsArray() @ArrayMaxSize(50) @ArrayUnique() @IsUUID('4', { each: true })
  branchIds?: string[];

  @ApiPropertyOptional({ type: [String] }) @ValidateIf((input: StaffInput) => input.serviceIds !== undefined)
  @IsArray() @ArrayMaxSize(200) @ArrayUnique() @IsUUID('4', { each: true })
  serviceIds?: string[];
}

export class PatchStaffInput extends PartialType(StaffInput, { skipNullProperties: false }) {}

class BonusTierInput {
  @ApiProperty() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(10000000)
  min!: number;

  @ApiProperty({ type: Number, nullable: true }) @ValidateIf((input: BonusTierInput) => input.max !== null)
  @IsNumber({ maxDecimalPlaces: 2 }) @Max(10000000)
  max!: number | null;

  @ApiProperty() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100)
  rate!: number;
}

export class BonusScheduleInput {
  @ApiProperty({ type: [BonusTierInput] }) @IsArray() @ArrayMaxSize(30)
  @ValidateNested({ each: true }) @Type(() => BonusTierInput)
  tiers!: BonusTierInput[];
}
