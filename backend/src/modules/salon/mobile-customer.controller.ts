import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';
import { AuthGuard, CurrentUser } from '../auth/auth.guard.js';
import type { SignedInUser } from '../auth/session.service.js';
import { BookingChangeInput, BookingInput, ServicesInput } from './booking.inputs.js';
import { BookingService } from './booking.service.js';
import { CustomerCatalogService } from './customer-catalog.service.js';

const uuid = new ParseUUIDPipe({ version: '4' });

class SavedFavouriteInput {
  @ApiProperty() @IsBoolean()
  saved!: boolean;
}

@ApiTags('Mobile customer')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('customer')
export class MobileCustomerController {
  constructor(private readonly catalog: CustomerCatalogService, private readonly bookings: BookingService) {}

  @Get('salons')
  directory() {
    return this.catalog.directory(true);
  }

  @Get('salons/:branchId')
  detail(@Param('branchId', uuid) branchId: string) {
    return this.catalog.detail(branchId, true);
  }

  @Get('favourites')
  favourites(@CurrentUser() user: SignedInUser) {
    return this.catalog.favourites(user.userId,true);
  }

  @Put('favourites/branches/:branchId')
  @HttpCode(204)
  saveBranch(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string, @Body() input: SavedFavouriteInput) {
    return this.catalog.favouriteBranch(user.userId, branchId, input.saved);
  }

  @Put('favourites/branches/:branchId/barbers/:barberId')
  @HttpCode(204)
  saveBarber(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string,
    @Param('barberId', uuid) barberId: string, @Body() input: SavedFavouriteInput) {
    return this.catalog.favouriteBarber(user.userId, branchId, barberId, input.saved);
  }

  @Post('salons/:branchId/slots')
  @HttpCode(200)
  slots(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string, @Body() input: ServicesInput) {
    return this.bookings.slots(branchId, input, user.userId);
  }

  @Post('salons/:branchId/bookings')
  book(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string, @Body() input: BookingInput) {
    return this.bookings.create(user.userId, branchId, input, input.startAt, input.requestId);
  }

  @Get('bookings/:bookingId/slots')
  rescheduleSlots(@CurrentUser() user: SignedInUser, @Param('bookingId', uuid) bookingId: string) {
    return this.bookings.rescheduleSlots(user.userId, bookingId);
  }

  @Post('bookings/:bookingId/change')
  @HttpCode(200)
  change(@CurrentUser() user: SignedInUser, @Param('bookingId', uuid) bookingId: string, @Body() input: BookingChangeInput) {
    return this.bookings.change(user.userId, bookingId, input.action, input.startAt);
  }
}
