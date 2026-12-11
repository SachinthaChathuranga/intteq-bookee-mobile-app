import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Length, Matches, Max, MaxLength, Min } from 'class-validator';
import { AuthGuard, CurrentUser } from '../auth/auth.guard.js';
import type { SignedInUser } from '../auth/session.service.js';
import { CustomerHistoryQuery } from './customer-history.js';
import { VisitProfileService } from './visit-profile.service.js';

const uuid = new ParseUUIDPipe({ version:'4' });

class VisitReviewInput {
  @ApiProperty({ minimum:1,maximum:5 }) @IsInt() @Min(1) @Max(5)
  stars!: number;

  @ApiPropertyOptional({ maxLength:500 }) @IsOptional() @IsString() @MaxLength(500)
  comment?: string;
}

class NoteInput {
  @ApiProperty({ maxLength:1000 }) @IsString() @Length(1,1000) @Matches(/\S/)
  note!: string;
}

@ApiTags('Mobile visit history and reviews')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('customer')
export class VisitProfileController {
  constructor(private readonly visits:VisitProfileService) {}

  @Get('visits')
  history(@CurrentUser() user:SignedInUser) {
    return this.visits.history(user.userId);
  }

  @Get('visits/history')
  pagedHistory(@CurrentUser() user:SignedInUser,@Query() query:CustomerHistoryQuery) {
    return this.visits.pagedHistory(user.userId,query);
  }

  @Get('visits/unrated')
  unrated(@CurrentUser() user:SignedInUser) {
    return this.visits.unrated(user.userId);
  }

  @Get('salons/:branchId/barbers/:barberId')
  barber(@Param('branchId',uuid) branchId:string,@Param('barberId',uuid) barberId:string) {
    return this.visits.barber(branchId,barberId);
  }

  @Put('visits/:paymentId/review')
  @HttpCode(200)
  review(@CurrentUser() user:SignedInUser,@Param('paymentId',uuid) id:string,@Body() input:VisitReviewInput) {
    return this.visits.review(user.userId,id,input.stars,input.comment ?? '');
  }
}

@ApiTags('Barber customer notes')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('salon/customer-notes')
export class CustomerNotesController {
  constructor(private readonly visits:VisitProfileService) {}

  @Get(':customerId')
  get(@CurrentUser() user:SignedInUser,@Param('customerId',uuid) customerId:string) {
    return this.visits.note(user.userId,customerId);
  }

  @Put(':customerId')
  set(@CurrentUser() user:SignedInUser,@Param('customerId',uuid) customerId:string,@Body() input:NoteInput) {
    return this.visits.setNote(user.userId,customerId,input.note);
  }
}
