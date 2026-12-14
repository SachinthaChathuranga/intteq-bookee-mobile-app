import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsObject, IsString, IsUUID,
  Length, Matches, Max, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';
import { BranchInput, LocationInput } from '../auth/inputs.js';

const audiences = ['MENS', 'LADIES', 'BOTH'] as const;
const categories = ['STANDARD', 'SPECIAL', 'PACKAGE'] as const;
const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export class CreateBranchInput extends BranchInput {
  @ApiPropertyOptional({ enum: audiences }) @ValidateIf((body: CreateBranchInput) => body.audience !== undefined) @IsIn(audiences)
  audience?: typeof audiences[number];

  @ApiPropertyOptional({ maxLength: 2000 }) @ValidateIf((body: CreateBranchInput) => body.description !== undefined)
  @IsString() @MaxLength(2000)
  description?: string;
}

export class PatchBranchInput {
  @ApiPropertyOptional({ maxLength: 120 }) @ValidateIf((body: PatchBranchInput) => body.name !== undefined)
  @IsString() @Length(1, 120) @Matches(/\S/)
  name?: string;

  @ApiPropertyOptional({ type: LocationInput }) @ValidateIf((body: PatchBranchInput) => body.location !== undefined)
  @IsObject() @ValidateNested() @Type(() => LocationInput)
  location?: LocationInput;

  @ApiPropertyOptional({ maxLength: 2000 }) @ValidateIf((body: PatchBranchInput) => body.description !== undefined)
  @IsString() @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional({ enum: audiences }) @ValidateIf((body: PatchBranchInput) => body.audience !== undefined) @IsIn(audiences)
  audience?: typeof audiences[number];

  @ApiPropertyOptional({ type: String, nullable: true }) @ValidateIf((body: PatchBranchInput) => body.publicPhone != null)
  @IsString() @Matches(/^(?=(?:.*\d){7})\+?[\d ()-]{7,24}$/)
  publicPhone?: string | null;
}

export class HoursDayInput {
  @ApiProperty({ minimum: 0, maximum: 6 }) @IsInt() @Min(0) @Max(6)
  day!: number;

  @ApiProperty({ example: '09:00' }) @IsString() @Matches(clock)
  opens!: string;

  @ApiProperty({ example: '21:00' }) @IsString() @Matches(clock)
  closes!: string;
}

export class UpdateHoursInput {
  @ApiProperty({ type: [HoursDayInput] })
  @IsArray() @ArrayMaxSize(7) @ArrayUnique((item: HoursDayInput) => item?.day) @ValidateNested({ each: true }) @Type(() => HoursDayInput)
  hours!: HoursDayInput[];
}

export class BoolInput {
  @ApiProperty() @IsBoolean()
  enabled!: boolean;
}

export class CreateServiceInput {
  @ApiProperty({ maxLength: 120 }) @IsString() @Length(1, 120) @Matches(/\S/)
  name!: string;

  @ApiPropertyOptional({ maxLength: 500 }) @ValidateIf((body: CreateServiceInput) => body.description !== undefined)
  @IsString() @MaxLength(500)
  description?: string;

  @ApiProperty({ minimum: 0, maximum: 10000000 }) @IsInt() @Min(0) @Max(10000000)
  priceLkr!: number;

  @ApiProperty({ minimum: 5, maximum: 480 }) @IsInt() @Min(5) @Max(480)
  durationMinutes!: number;

  @ApiProperty({ enum: categories }) @IsIn(categories)
  category!: typeof categories[number];
}

export class GalleryTitleInput {
  @ApiProperty({ maxLength: 120 }) @IsString() @MaxLength(120)
  title!: string;
}

export class CoverInput {
  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  @ValidateIf((body: CoverInput) => body.photoId !== null) @IsUUID('4')
  photoId!: string | null;
}
