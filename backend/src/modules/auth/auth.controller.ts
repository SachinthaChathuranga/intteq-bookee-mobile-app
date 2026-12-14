import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth, ApiConflictResponse, ApiExtraModels, ApiNoContentResponse, ApiOkResponse, ApiOperation,
  ApiProperty, ApiTags, ApiUnauthorizedResponse, getSchemaPath,
} from '@nestjs/swagger';
import type { IncomingMessage } from 'node:http';
import { ENVIRONMENT } from '../../config/environment.js';
import type { Environment } from '../../config/environment.js';
import { AuthGuard, clientAddress, CurrentUser } from './auth.guard.js';
import { AuthService } from './auth.service.js';
import { OAuthChallengeInput, OAuthExchangeInput, OAuthLinkInput, OtpRequestInput, OtpVerifyInput,
  RefreshInput, ResetPasswordInput, SignInInput, SignupInput } from './inputs.js';
import { OAuthService } from './oauth.service.js';
import { OtpService } from './otp.service.js';
import { AuthRateLimit } from './rate-limit.js';
import { SessionService } from './session.service.js';
import type { SignedInUser } from './session.service.js';

class TokenResponse {
  @ApiProperty() accessToken!: string;
  @ApiProperty({ type: String, nullable: true }) refreshToken!: string | null;
  @ApiProperty() expiresIn!: number;
  @ApiProperty({ enum: ['Bearer'] }) tokenType!: 'Bearer';
}

class OAuthSignedInResponse extends TokenResponse {
  @ApiProperty({ enum: ['SIGNED_IN'] }) status!: 'SIGNED_IN';
}

class OAuthTicketResponse {
  @ApiProperty({ enum: ['ONBOARDING_REQUIRED', 'LINK_REQUIRED'] }) status!: 'ONBOARDING_REQUIRED' | 'LINK_REQUIRED';
  @ApiProperty() oauthTicket!: string;
  @ApiProperty({ type: String, nullable: true }) verifiedEmail!: string | null;
  @ApiProperty() expiresIn!: number;
}

@ApiTags('Authentication')
@ApiExtraModels(OAuthSignedInResponse, OAuthTicketResponse)
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly otp: OtpService,
    private readonly oauth: OAuthService,
    private readonly sessions: SessionService,
    private readonly rateLimit: AuthRateLimit,
    @Inject(ENVIRONMENT) private readonly environment: Environment,
  ) {}

  @Post('otp/request')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Send an email or SMS verification code' })
  requestOtp(@Body() body: OtpRequestInput, @Req() request: IncomingMessage) {
    return this.otp.request(body, this.address(request));
  }

  @Post('otp/verify')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Exchange a verification code for a single-use proof' })
  @ApiUnauthorizedResponse({ description: 'The code is invalid, expired, or exhausted' })
  verifyOtp(@Body() body: OtpVerifyInput, @Req() request: IncomingMessage) {
    return this.otp.verify(body, this.address(request));
  }

  @Post('signup')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Create a customer or submit an owner’s business for review' })
  @ApiOkResponse({ type: TokenResponse })
  @ApiConflictResponse({ description: 'A verified contact or provider identity already belongs to an account' })
  signUp(@Body() body: SignupInput, @Req() request: IncomingMessage) {
    return this.auth.signUp(body, this.address(request));
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Sign in with a verified phone number or email and a password' })
  @ApiOkResponse({ type: TokenResponse })
  @ApiUnauthorizedResponse({ description: 'Invalid sign-in credentials' })
  signIn(@Body() body: SignInInput, @Req() request: IncomingMessage) {
    return this.auth.signIn(body, this.address(request));
  }

  @Post('password/reset')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Reset the password using a verified reset proof' })
  resetPassword(@Body() body: ResetPasswordInput, @Req() request: IncomingMessage) {
    return this.auth.resetPassword(body, this.address(request));
  }

  @Post('oauth/challenge')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get a single-use nonce for Google or Apple sign-in' })
  oauthChallenge(@Body() body: OAuthChallengeInput, @Req() request: IncomingMessage) {
    return this.oauth.challenge(body.provider, this.address(request));
  }

  @Post('oauth/exchange')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify a Google or Apple identity token and enter or onboard its account' })
  @ApiOkResponse({ schema: { oneOf: [{ $ref: getSchemaPath(OAuthSignedInResponse) }, { $ref: getSchemaPath(OAuthTicketResponse) }] } })
  oauthExchange(@Body() body: OAuthExchangeInput, @Req() request: IncomingMessage) {
    return this.oauth.exchange(body, this.address(request));
  }

  @Post('oauth/link')
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Link a verified provider identity to the signed-in Bookee account' })
  @ApiNoContentResponse()
  async linkIdentity(@CurrentUser() user: SignedInUser, @Body() body: OAuthLinkInput, @Req() request: IncomingMessage) {
    await this.rateLimit.hit(`oauth:link:${this.address(request)}`, 20, 600);
    return this.auth.linkIdentity(user.userId, body.oauthTicket);
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Rotate a Remember me refresh token' })
  @ApiOkResponse({ type: TokenResponse })
  async refresh(@Body() body: RefreshInput, @Req() request: IncomingMessage) {
    await this.rateLimit.hit(`session:refresh:${this.address(request)}`, 60, 600);
    return this.sessions.refresh(body.refreshToken);
  }

  @Post('logout')
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Revoke the current session' })
  @ApiNoContentResponse()
  logout(@CurrentUser() user: SignedInUser) {
    return this.sessions.logout(user);
  }

  @Get('me')
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Read the signed-in profile and current workspace assignments' })
  profile(@CurrentUser() user: SignedInUser) {
    return this.auth.profile(user.userId);
  }

  private address(request: IncomingMessage) {
    return clientAddress(request, this.environment);
  }
}

@ApiTags('Workspaces')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('workspaces')
export class WorkspaceController {
  constructor(private readonly auth: AuthService) {}

  @Get('branches/:branchId')
  @ApiOperation({ summary: 'Read a branch workspace within the account’s assigned scope' })
  branch(@CurrentUser() user: SignedInUser, @Param('branchId', new ParseUUIDPipe({ version: '4' })) branchId: string) {
    return this.auth.branchWorkspace(user.userId, branchId);
  }
}
