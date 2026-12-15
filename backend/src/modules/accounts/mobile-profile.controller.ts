import {
  BadRequestException, Body, Controller, Get, HttpCode, Inject, Param, ParseUUIDPipe, Patch, Post, Req, Res,
  StreamableFile, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { Equals, IsIn, IsObject, IsString, Length, Matches, MaxLength, ValidateIf, ValidateNested } from 'class-validator';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { ENVIRONMENT } from '../../config/environment.js';
import type { Environment } from '../../config/environment.js';
import { AuthGuard, clientAddress, CurrentUser } from '../auth/auth.guard.js';
import { LocationInput, OtpVerifyInput } from '../auth/inputs.js';
import { OtpService } from '../auth/otp.service.js';
import type { SignedInUser } from '../auth/session.service.js';
import { WebProfileService } from '../web/web-profile.service.js';
import { AccountProfileService, maxImageBytes, maxPickerImageLength, pickerImage } from './mobile-profile.service.js';
import type { ProfilePatch } from './mobile-profile.service.js';

class ProfilePatchInput implements ProfilePatch {
  @ApiPropertyOptional({ maxLength: 120 })
  @ValidateIf((input: ProfilePatchInput) => input.name !== undefined) @IsString() @Length(1, 120) @Matches(/\S/)
  name?: string;

  @ApiPropertyOptional({ enum: ['en', 'si', 'ta'] })
  @ValidateIf((input: ProfilePatchInput) => input.language !== undefined) @IsIn(['en', 'si', 'ta'])
  language?: 'en' | 'si' | 'ta';

  @ApiPropertyOptional({ enum: ['system', 'light', 'dark'] })
  @ValidateIf((input: ProfilePatchInput) => input.theme !== undefined) @IsIn(['system', 'light', 'dark'])
  theme?: 'system' | 'light' | 'dark';

  @ApiPropertyOptional({ type: LocationInput, nullable: true })
  @ValidateIf((input: ProfilePatchInput) => input.location !== undefined && input.location !== null)
  @IsObject() @ValidateNested() @Type(() => LocationInput)
  location?: LocationInput | null;
}

class ContactRequestInput {
  @ApiProperty({ enum: ['phone', 'email'] }) @IsIn(['phone', 'email'])
  channel!: 'phone' | 'email';

  @ApiProperty({ maxLength: 254 }) @IsString() @Length(1, 254)
  destination!: string;
}

class ContactProofInput {
  @ApiProperty() @IsString() @Matches(/^[A-Za-z0-9_-]{43}$/)
  proof!: string;
}

export class PickerImageInput {
  @ApiProperty({ maxLength: maxPickerImageLength, description: 'JPEG data URL from the mobile camera or gallery picker' })
  @IsString() @MaxLength(maxPickerImageLength)
  imageData!: string;
}

class MobileAccountDeletionInput {
  @ApiProperty({ example: true })
  @Equals(true)
  confirm!: true;
}

@ApiTags('Mobile profile')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('profile')
export class MobileProfileController {
  constructor(
    private readonly profile: AccountProfileService,
    private readonly webProfile: WebProfileService,
    private readonly otp: OtpService,
    @Inject(ENVIRONMENT) private readonly env: Environment,
  ) {}

  @Patch()
  update(@CurrentUser() user: SignedInUser, @Body() input: ProfilePatchInput) {
    return this.profile.update(user.userId, input);
  }

  @Post('contact/otp/request')
  @HttpCode(200)
  requestOtp(@CurrentUser() user: SignedInUser, @Body() input: ContactRequestInput, @Req() request: IncomingMessage) {
    return this.otp.request({ ...input, purpose: 'contact_change' }, clientAddress(request, this.env), user.userId);
  }

  @Post('contact/otp/verify')
  @HttpCode(200)
  verifyOtp(@CurrentUser() user: SignedInUser, @Body() input: OtpVerifyInput, @Req() request: IncomingMessage) {
    return this.otp.verify(input, clientAddress(request, this.env), user.userId);
  }

  @Patch('contact')
  confirmContact(@CurrentUser() user: SignedInUser, @Body() input: ContactProofInput) {
    return this.profile.confirmContact(user.userId, input.proof);
  }

  @Post('avatar')
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' } } } })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: maxImageBytes, files: 1, fields: 0 } }))
  uploadAvatar(@CurrentUser() user: SignedInUser, @UploadedFile() file?: { buffer: Buffer }) {
    if (!file) throw new BadRequestException({ code: 'IMAGE_REQUIRED' });
    return this.profile.uploadAvatar(user.userId, file.buffer);
  }

  @Post('avatar/data')
  uploadPickerAvatar(@CurrentUser() user: SignedInUser, @Body() input: PickerImageInput) {
    return this.profile.uploadAvatar(user.userId, pickerImage(input.imageData));
  }

  @Get('deletion-request')
  deletionRequest(@CurrentUser() user: SignedInUser) {
    return this.webProfile.accountDeletionRequest(user.userId);
  }

  @Post('deletion-request')
  @HttpCode(200)
  requestDeletion(@CurrentUser() user: SignedInUser, @Body() _input: MobileAccountDeletionInput) {
    return this.webProfile.requestAccountDeletion(user.userId);
  }
}

@ApiTags('Media')
@Controller('media')
export class MediaController {
  constructor(private readonly profile: AccountProfileService) {}

  @Get(':id')
  async get(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Res({ passthrough: true }) res: ServerResponse) {
    const image = await this.profile.readImage(id);
    if (image.kind === 'redirect') {
      res.statusCode = 302;
      res.setHeader('Location', image.url);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.end();
      return;
    }
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return new StreamableFile(image.content, { type: image.contentType, length: image.content.length });
  }
}
