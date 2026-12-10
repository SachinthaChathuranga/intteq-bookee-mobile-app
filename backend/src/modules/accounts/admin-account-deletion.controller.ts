import { Body, CanActivate, Controller, ExecutionContext, ForbiddenException, Get, HttpCode, Inject, Injectable, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiProperty, ApiPropertyOptional, ApiQuery, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional } from 'class-validator';
import type { IncomingMessage } from 'node:http';
import { Database } from '../../database/database.js';
import { ENVIRONMENT } from '../../config/environment.js';
import type { Environment } from '../../config/environment.js';
import { AuthGuard, clientAddress, CurrentUser } from '../auth/auth.guard.js';
import type { AuthRequest } from '../auth/auth.guard.js';
import { AuthService } from '../auth/auth.service.js';
import { SignInInput } from '../auth/inputs.js';
import type { SignedInUser } from '../auth/session.service.js';
import { AccountDeletionService, deletionReasons, reviewActions } from './account-deletion.service.js';
import type { DeletionReason, ReviewAction } from './account-deletion.service.js';

@Injectable()
export class SuperAdminGuard implements CanActivate {
  constructor(private readonly database: Database) {}

  async canActivate(context: ExecutionContext) {
    const { user } = context.switchToHttp().getRequest<AuthRequest>();
    const result = await this.database.query("SELECT 1 FROM role_assignments WHERE user_id = $1 AND role = 'SUPER_ADMIN'", [user.userId]);
    if (!result.rowCount) throw new ForbiddenException();
    return true;
  }
}

class DeletionRequestDecisionInput {
  @ApiProperty({ enum: reviewActions }) @IsIn(reviewActions)
  action!: ReviewAction;

  @ApiPropertyOptional({ type: Boolean, description: 'Required to record a request as completed' })
  @IsOptional() @IsBoolean()
  confirmed?: boolean;
}

class DeletionQueueEntry {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: ['PENDING', 'IN_REVIEW', 'COMPLETED', 'REJECTED'] }) status!: string;
  @ApiProperty({ format: 'date-time' }) requestedAt!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) reviewedAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) requesterName!: string | null;
  @ApiProperty({ type: String, nullable: true }) contact!: string | null;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) matchedUserId!: string | null;
  @ApiProperty({ type: String, nullable: true }) matchedUserName!: string | null;
  @ApiProperty({ type: String, enum: deletionReasons, nullable: true }) reason!: DeletionReason | null;
  @ApiProperty({ type: String, maxLength: 500, nullable: true }) reasonDetails!: string | null;
}

class DeletionQueueResponse {
  @ApiProperty({ type: [DeletionQueueEntry] }) requests!: DeletionQueueEntry[];
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) nextCursor!: string | null;
}

@ApiTags('Super Admin')
@Controller('admin/account-deletion-requests')
export class AdminAccountDeletionController {
  constructor(
    private readonly requests: AccountDeletionService,
    private readonly auth: AuthService,
    @Inject(ENVIRONMENT) private readonly env: Environment,
  ) {}

  @Post('session')
  @HttpCode(200)
  session(@Body() body: SignInInput, @Req() request: IncomingMessage) {
    return this.auth.signInAdmin(body, clientAddress(request, this.env));
  }

  @Get()
  @ApiBearerAuth()
  @ApiQuery({ name: 'scope', enum: ['open', 'closed'], required: false })
  @ApiQuery({ name: 'before', required: false, schema: { type: 'string', format: 'uuid' } })
  @ApiOkResponse({ type: DeletionQueueResponse })
  @UseGuards(AuthGuard, SuperAdminGuard)
  list(@Query('scope') scope: string, @Query('before', new ParseUUIDPipe({ version: '4', optional: true })) before?: string) {
    return this.requests.list(scope === 'closed', before);
  }

  @Patch(':id')
  @ApiBearerAuth()
  @UseGuards(AuthGuard, SuperAdminGuard)
  review(@CurrentUser() admin: SignedInUser, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() body: DeletionRequestDecisionInput) {
    return this.requests.review(admin.userId, id, body.action, body.confirmed);
  }
}
