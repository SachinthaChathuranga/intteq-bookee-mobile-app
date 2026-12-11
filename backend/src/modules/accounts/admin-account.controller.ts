import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { AuthGuard, CurrentUser } from '../auth/auth.guard.js';
import type { SignedInUser } from '../auth/session.service.js';
import { SuperAdminGuard } from './admin-account-deletion.controller.js';
import { accountStatuses, AdminAccountService } from './admin-account.service.js';
import type { AccountStatus } from './admin-account.service.js';

class AdminAccountQuery {
  @ApiPropertyOptional({ enum: accountStatuses }) @IsOptional() @IsIn(accountStatuses)
  status?: AccountStatus;

  @ApiPropertyOptional({ maxLength: 254 }) @IsOptional() @IsString() @MaxLength(254)
  search?: string;

  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID('4')
  before?: string;

  @ApiPropertyOptional({ default: 50, minimum: 1, maximum: 100 })
  @Type(() => Number) @IsInt() @Min(1) @Max(100)
  limit = 50;
}

class AdminAccountStatusInput {
  @ApiProperty({ enum: accountStatuses }) @IsIn(accountStatuses)
  status!: AccountStatus;
}

@ApiTags('Super Admin accounts')
@ApiBearerAuth()
@UseGuards(AuthGuard, SuperAdminGuard)
@Controller('admin/accounts')
export class AdminAccountController {
  constructor(private readonly accounts: AdminAccountService) {}

  @Get()
  @ApiOperation({ summary: 'Find registered people and see their account access status' })
  list(@Query() query: AdminAccountQuery) {
    return this.accounts.list(query);
  }

  @Patch(':userId/status')
  @ApiOperation({ summary: 'Suspend or reactivate an individual account' })
  setStatus(@CurrentUser() admin: SignedInUser, @Param('userId', new ParseUUIDPipe({ version: '4' })) userId: string,
    @Body() body: AdminAccountStatusInput) {
    return this.accounts.setStatus(admin.userId, userId, body.status);
  }
}
