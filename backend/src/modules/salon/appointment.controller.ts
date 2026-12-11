import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsIn, IsISO8601, IsOptional, IsString, IsUUID, Matches, MaxLength, ValidateIf } from 'class-validator';
import { AuthGuard, CurrentUser } from '../auth/auth.guard.js';
import type { SignedInUser } from '../auth/session.service.js';
import { BookingService } from './booking.service.js';
import { ServicesInput, StaffEditBookingInput } from './booking.inputs.js';
import { CustomerHistoryQuery } from './customer-history.js';
import { CompleteVisitInput } from './queue.inputs.js';

const uuid = new ParseUUIDPipe({ version: '4' });
const decisions = ['approve', 'suggest', 'reject', 'complete', 'cancel', 'no-show'] as const;

class StaffDecisionInput extends CompleteVisitInput {
  @ApiProperty({ enum: decisions })
  @IsIn(decisions)
  action!: typeof decisions[number];

  @ApiPropertyOptional({ format: 'date-time', description: 'Required when suggesting a different appointment time' })
  @ValidateIf((record: StaffDecisionInput) => record.action === 'suggest' || record.startAt !== undefined)
  @IsISO8601({ strict: true }) @Matches(/(?:Z|[+-]\d\d:\d\d)$/)
  startAt?: string;

  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID('4')
  barberId?: string;

  @ApiPropertyOptional({ maxLength: 240 }) @IsOptional() @IsString() @MaxLength(240)
  note?: string;
}

@ApiTags('Mobile appointments')
@ApiBearerAuth()
@Controller('appointments')
@UseGuards(AuthGuard)
export class AppointmentController {
  constructor(private readonly bookings: BookingService) {}

  @Get('mine')
  mine(@CurrentUser() user: SignedInUser) {
    return this.bookings.list(user.userId);
  }

  @Get('mine/history')
  history(@CurrentUser() user: SignedInUser, @Query() query: CustomerHistoryQuery) {
    return this.bookings.history(user.userId, query);
  }

  @Get('branches/:branchId/requests')
  staffList(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string) {
    return this.bookings.staffList(user.userId, branchId);
  }

  @Get('staff/:bookingId/slots')
  staffSlots(@CurrentUser() user: SignedInUser, @Param('bookingId', uuid) bookingId: string) {
    return this.bookings.staffSlots(user.userId, bookingId);
  }

  @Post('branches/:branchId/availability')
  @HttpCode(200)
  availability(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string, @Body() input: ServicesInput) {
    return this.bookings.branchAvailability(user.userId, branchId, input);
  }

  @Post('staff/:bookingId/decision')
  @HttpCode(200)
  staffUpdate(@CurrentUser() user: SignedInUser, @Param('bookingId', uuid) bookingId: string, @Body() body: StaffDecisionInput) {
    return this.bookings.staffUpdate(user.userId, bookingId, body);
  }

  @Patch('staff/:bookingId')
  edit(@CurrentUser() user: SignedInUser, @Param('bookingId', uuid) bookingId: string, @Body() body: StaffEditBookingInput) {
    return this.bookings.editApproved(user.userId, bookingId, body);
  }
}
