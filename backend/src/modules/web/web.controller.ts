import { Body, Controller, Get, HttpCode, Inject, Param, ParseUUIDPipe, Post, Put, Req, Res, UseGuards } from '@nestjs/common';
import { ApiNoContentResponse, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Equals, IsBoolean, IsIn, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { ENVIRONMENT } from '../../config/environment.js';
import type { Environment } from '../../config/environment.js';
import { clientAddress, CurrentUser } from '../auth/auth.guard.js';
import { AccountDeletionService, deletionReasons } from '../accounts/account-deletion.service.js';
import type { DeletionReason } from '../accounts/account-deletion.service.js';
import { AuthService } from '../auth/auth.service.js';
import { OtpRequestInput, OtpVerifyInput, ResetPasswordInput, SignInInput, SignupInput } from '../auth/inputs.js';
import { OtpService } from '../auth/otp.service.js';
import { SessionService } from '../auth/session.service.js';
import type { SignedInUser } from '../auth/session.service.js';
import { BookingService } from '../salon/booking.service.js';
import { BookingChangeInput, BookingInput, ServicesInput } from '../salon/booking.inputs.js';
import { CustomerCatalogService } from '../salon/customer-catalog.service.js';
import { RequireWebSession, setSessionCookie, WebOriginGuard } from './web.guard.js';
import { WebProfileService } from './web-profile.service.js';

const uuid = new ParseUUIDPipe({ version: '4' });

class ProfileInput {
  @ApiProperty({ minLength: 1, maxLength: 120 })
  @IsString() @Length(1, 120) @Matches(/\S/)
  name!: string;

  @ApiProperty({ enum: ['en', 'si', 'ta'] })
  @IsIn(['en', 'si', 'ta'])
  language!: 'en' | 'si' | 'ta';
}

class FavouriteInput {
  @ApiProperty({ type: Boolean })
  @IsBoolean()
  saved!: boolean;
}

class AccountDeletionInput {
  @ApiProperty({ enum: [true] })
  @Equals(true)
  confirm!: true;
}

class PublicAccountDeletionInput {
  @ApiProperty({ maxLength: 120 }) @IsString() @Length(1, 120) @Matches(/\S/)
  name!: string;

  @ApiProperty({ maxLength: 254 }) @IsString() @Length(1, 254)
  identifier!: string;

  @ApiPropertyOptional({ enum: deletionReasons }) @IsOptional() @IsIn(deletionReasons)
  reason?: DeletionReason;

  @ApiPropertyOptional({ type: String, maxLength: 500 }) @IsOptional() @IsString() @MaxLength(500)
  reasonDetails?: string;
}

@ApiTags('Customer web')
@Controller('web')
@UseGuards(WebOriginGuard)
export class CustomerWebController {
  constructor(
    private readonly auth: AuthService,
    private readonly otp: OtpService,
    private readonly sessions: SessionService,
    private readonly profile: WebProfileService,
    private readonly bookings: BookingService,
    private readonly catalog: CustomerCatalogService,
    private readonly deletion: AccountDeletionService,
    @Inject(ENVIRONMENT) private readonly env: Environment,
  ) {}

  @Get('salons')
  directory() {
    return this.catalog.directory();
  }

  @Get('salons/:branchId')
  @RequireWebSession()
  detail(@Param('branchId', uuid) branchId: string) {
    return this.catalog.detail(branchId);
  }

  @Post('auth/login')
  @HttpCode(200)
  async login(@Body() body: SignInInput, @Req() request: IncomingMessage, @Res({ passthrough: true }) response: ServerResponse) {
    const session = await this.auth.signInWeb(body, clientAddress(request, this.env));
    setSessionCookie(response, this.env, session.cookieToken, session.maxAge);
    return this.profile.profile(session.userId);
  }

  @Post('auth/signup')
  @HttpCode(200)
  async signup(@Body() body: SignupInput, @Req() request: IncomingMessage, @Res({ passthrough: true }) response: ServerResponse) {
    const session = await this.auth.signUpWeb(body, clientAddress(request, this.env));
    setSessionCookie(response, this.env, session.cookieToken, session.maxAge);
    return this.profile.profile(session.userId);
  }

  @Post('auth/otp/request')
  @HttpCode(200)
  requestCode(@Body() body: OtpRequestInput, @Req() request: IncomingMessage) {
    return this.otp.request(body, clientAddress(request, this.env));
  }

  @Post('auth/otp/verify')
  @HttpCode(200)
  verifyCode(@Body() body: OtpVerifyInput, @Req() request: IncomingMessage) {
    return this.otp.verify(body, clientAddress(request, this.env));
  }

  @Post('auth/reset')
  @HttpCode(204)
  reset(@Body() body: ResetPasswordInput, @Req() request: IncomingMessage) {
    return this.auth.resetPassword(body, clientAddress(request, this.env));
  }

  @Post('auth/logout')
  @RequireWebSession()
  @HttpCode(204)
  async logout(@CurrentUser() user: SignedInUser, @Res({ passthrough: true }) response: ServerResponse) {
    await this.sessions.logout(user);
    setSessionCookie(response, this.env, '', 0);
  }

  @Get('me')
  @RequireWebSession()
  session(@CurrentUser() user: SignedInUser) {
    return this.profile.profile(user.userId);
  }

  @Put('me')
  @RequireWebSession()
  updateProfile(@CurrentUser() user: SignedInUser, @Body() body: ProfileInput) {
    return this.profile.updateProfile(user.userId, body.name, body.language);
  }

  @Get('me/deletion-request')
  @RequireWebSession()
  accountDeletionRequest(@CurrentUser() user: SignedInUser) {
    return this.profile.accountDeletionRequest(user.userId);
  }

  @Post('me/deletion-request')
  @HttpCode(200)
  @RequireWebSession()
  requestAccountDeletion(@CurrentUser() user: SignedInUser, @Body() _body: AccountDeletionInput) {
    return this.profile.requestAccountDeletion(user.userId);
  }

  @Post('deletion-requests')
  @HttpCode(204)
  @ApiOperation({ summary: 'Submit a public account deletion request with an optional reason and explanation' })
  @ApiNoContentResponse({ description: 'Request received without disclosing whether the contact matches an account' })
  publicAccountDeletion(@Body() body: PublicAccountDeletionInput, @Req() request: IncomingMessage) {
    return this.deletion.request(body, clientAddress(request, this.env));
  }

  @Get('favourites')
  @RequireWebSession()
  favourites(@CurrentUser() user: SignedInUser) {
    return this.catalog.favourites(user.userId);
  }

  @Put('favourites/branches/:branchId')
  @RequireWebSession()
  @HttpCode(204)
  favouriteBranch(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string, @Body() body: FavouriteInput) {
    return this.catalog.favouriteBranch(user.userId, branchId, body.saved);
  }

  @Put('favourites/branches/:branchId/barbers/:barberId')
  @RequireWebSession()
  @HttpCode(204)
  favouriteBarber(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string,
    @Param('barberId', uuid) barberId: string, @Body() body: FavouriteInput) {
    return this.catalog.favouriteBarber(user.userId, branchId, barberId, body.saved);
  }

  @Post('salons/:branchId/slots')
  @HttpCode(200)
  @RequireWebSession()
  slots(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string, @Body() body: ServicesInput) {
    return this.bookings.slots(branchId, body, user.userId);
  }

  @Post('salons/:branchId/bookings')
  @RequireWebSession()
  book(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string, @Body() body: BookingInput) {
    return this.bookings.create(user.userId, branchId, body, body.startAt, body.requestId);
  }

  @Get('bookings')
  @RequireWebSession()
  myBookings(@CurrentUser() user: SignedInUser) {
    return this.bookings.list(user.userId);
  }

  @Get('bookings/:bookingId/slots')
  @RequireWebSession()
  rescheduleSlots(@CurrentUser() user: SignedInUser, @Param('bookingId', uuid) bookingId: string) {
    return this.bookings.rescheduleSlots(user.userId, bookingId);
  }

  @Post('bookings/:bookingId/change')
  @RequireWebSession()
  @HttpCode(200)
  change(@CurrentUser() user: SignedInUser, @Param('bookingId', uuid) bookingId: string, @Body() body: BookingChangeInput) {
    return this.bookings.change(user.userId, bookingId, body.action, body.startAt);
  }
}

