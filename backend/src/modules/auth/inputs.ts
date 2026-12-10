import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsNumber, IsObject, IsOptional,
  IsString, IsUUID, Length, Matches, Max, Min, ValidateNested,
} from 'class-validator';

export const providers = ['google', 'apple'] as const;
export type AuthProvider = (typeof providers)[number];
const channels = ['phone', 'email'] as const;
const purposes = ['signup', 'reset'] as const;
export type OtpPurpose = (typeof purposes)[number];
const opaqueToken = /^[A-Za-z0-9_-]{43}$/;

export class OtpRequestInput {
  @ApiProperty({ enum: channels }) @IsIn(channels)
  channel!: (typeof channels)[number];

  @ApiProperty() @IsString() @Length(1, 254)
  destination!: string;

  @ApiProperty({ enum: purposes }) @IsIn(purposes)
  purpose!: OtpPurpose;
}

export class OtpVerifyInput {
  @ApiProperty({ format: 'uuid' }) @IsUUID('4')
  challengeId!: string;

  @ApiProperty({ pattern: '^\\d{6}$' }) @IsString() @Matches(/^\d{6}$/)
  code!: string;
}

export class OAuthChallengeInput {
  @ApiProperty({ enum: providers }) @IsIn(providers)
  provider!: AuthProvider;
}

export class OAuthExchangeInput extends OAuthChallengeInput {
  @ApiProperty({ format: 'uuid' }) @IsUUID('4')
  challengeId!: string;

  @ApiProperty() @IsString() @Length(32, 8192)
  idToken!: string;

  @ApiPropertyOptional() @IsOptional() @IsBoolean()
  rememberMe?: boolean;
}

export class OAuthLinkInput {
  @ApiProperty() @IsString() @Matches(opaqueToken)
  oauthTicket!: string;
}

export class LocationInput {
  @ApiProperty() @IsString() @Length(1, 300) @Matches(/\S/)
  label!: string;

  @ApiProperty() @IsNumber() @Min(-90) @Max(90)
  latitude!: number;

  @ApiProperty() @IsNumber() @Min(-180) @Max(180)
  longitude!: number;
}

export class BranchInput extends LocationInput {
  @ApiProperty() @IsString() @Length(1, 120) @Matches(/\S/)
  name!: string;
}

export class BusinessInput {
  @ApiProperty() @IsString() @Length(1, 120) @Matches(/\S/)
  name!: string;

  @ApiProperty({ type: [BranchInput] }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(30)
  @Type(() => BranchInput) @ValidateNested({ each: true })
  branches!: BranchInput[];
}

export class SignupInput {
  @ApiProperty({ enum: ['CUSTOMER', 'OWNER'] }) @IsIn(['CUSTOMER', 'OWNER'])
  role!: 'CUSTOMER' | 'OWNER';

  @ApiProperty() @IsString() @Length(1, 120) @Matches(/\S/)
  name!: string;

  @ApiProperty({ minLength: 8, maxLength: 128 }) @IsString() @Length(8, 128) @Matches(/\S/)
  password!: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(opaqueToken)
  phoneProof?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(opaqueToken)
  emailProof?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(opaqueToken)
  oauthTicket?: string;

  @ApiPropertyOptional({ type: LocationInput }) @IsOptional() @IsObject() @Type(() => LocationInput) @ValidateNested()
  location?: LocationInput;

  @ApiPropertyOptional({ type: BusinessInput }) @IsOptional() @IsObject() @Type(() => BusinessInput) @ValidateNested()
  business?: BusinessInput;

  @ApiPropertyOptional() @IsOptional() @IsBoolean()
  rememberMe?: boolean;
}

export class SignInInput {
  @ApiProperty({ description: 'Verified phone number or email address' }) @IsString() @Length(1, 254)
  identifier!: string;

  @ApiProperty() @IsString() @Length(1, 128)
  password!: string;

  @ApiPropertyOptional() @IsOptional() @IsBoolean()
  rememberMe?: boolean;
}

export class RefreshInput {
  @ApiProperty() @IsString() @Matches(opaqueToken)
  refreshToken!: string;
}

export class ResetPasswordInput {
  @ApiProperty() @IsString() @Matches(opaqueToken)
  proof!: string;

  @ApiProperty({ minLength: 8, maxLength: 128 }) @IsString() @Length(8, 128) @Matches(/\S/)
  password!: string;
}
