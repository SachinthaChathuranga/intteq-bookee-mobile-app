import { Body, Controller, Delete, Get, HttpCode, Param, ParseEnumPipe, ParseUUIDPipe, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { AuthGuard, CurrentUser } from '../auth/auth.guard.js';
import type { SignedInUser } from '../auth/session.service.js';
import { RangeInput } from './finance.inputs.js';
import { CompleteVisitInput, JoinQueueInput, QueueActionInput, QueueBarberInput, QueueFlagInput, QueueReorderInput,
  QueueUpdateInput, WalkInInput, WalkInLookupInput } from './queue.inputs.js';
import { QueueService } from './queue.service.js';

const uuid = new ParseUUIDPipe({ version: '4' });
const shiftActions = { start: 'start', pause: 'pause', resume: 'resume', end: 'end' } as const;
const queueActions = { seat: 'seat', noShow: 'no-show', left: 'left' } as const;

@ApiTags('Salon shifts and queue')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('salon/branches/:branchId')
export class StaffQueueController {
  constructor(private readonly queue: QueueService) {}

  @Get('live-floor')
  floor(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string) {
    return this.queue.floor(user.userId, branchId);
  }

  @Get('barbers/:barberId/shifts')
  @ApiOperation({ summary: 'Read one barber’s shifts for a branch and inclusive date range' })
  shiftHistory(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string,
    @Param('barberId', uuid) barberId: string, @Query() range: RangeInput) {
    return this.queue.shiftHistory(user.userId, branchId, barberId, range);
  }

  @Post('shifts/:action')
  @HttpCode(200)
  @ApiParam({ name: 'action', enum: Object.values(shiftActions) })
  shift(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string,
    @Param('action', new ParseEnumPipe(shiftActions)) action: keyof typeof shiftActions, @Body() input: QueueBarberInput) {
    return this.queue.shift(user.userId, branchId, action, input.barberId ?? undefined);
  }

  @Post('walk-ins')
  walkIn(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string, @Body() input: WalkInInput) {
    return this.queue.walkIn(user.userId, branchId, input);
  }

  @Get('walk-ins/customer')
  lookup(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string, @Query() input: WalkInLookupInput) {
    return this.queue.lookupWalkIn(user.userId, branchId, input.phone);
  }

  @Patch('walk-ins/:entryId')
  edit(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string,
    @Param('entryId', uuid) entryId: string, @Body() input: QueueUpdateInput) {
    return this.queue.editWalkIn(user.userId, branchId, entryId, input);
  }

  @Post('appointments/:appointmentId/arrive')
  @HttpCode(200)
  arrive(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string, @Param('appointmentId', uuid) appointmentId: string) {
    return this.queue.arrive(user.userId, branchId, appointmentId);
  }

  @Put('appointments/:appointmentId/no-show-flag')
  flagAppointment(@CurrentUser() user:SignedInUser,@Param('branchId',uuid) branchId:string,
    @Param('appointmentId',uuid) appointmentId:string,@Body() input:QueueFlagInput) {
    return this.queue.flagAppointment(user.userId,branchId,appointmentId,input.flagged);
  }

  @Put('queue/:entryId/assign')
  assign(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string,
    @Param('entryId', uuid) entryId: string, @Body() input: QueueBarberInput) {
    return this.queue.assign(user.userId, branchId, entryId, input.barberId ?? null);
  }

  @Post('queue/call-next')
  @HttpCode(200)
  next(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string, @Body() input: QueueBarberInput) {
    return this.queue.callNext(user.userId, branchId, input.barberId ?? undefined);
  }

  @Post('queue/start-next')
  @HttpCode(200)
  @ApiOperation({ summary: 'Pick and start the next eligible customer in one transaction' })
  startNext(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string, @Body() input: QueueBarberInput) {
    return this.queue.callNext(user.userId, branchId, input.barberId ?? undefined, true);
  }

  @Post('queue/reassign-all')
  @HttpCode(200)
  reassignAll(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string, @Body() input: QueueBarberInput) {
    return this.queue.bulkReassign(user.userId, branchId, input.barberId ?? undefined);
  }

  @Post('queue/confirm-no-shows')
  @HttpCode(200)
  confirmFlags(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string) {
    return this.queue.confirmFlagged(user.userId, branchId);
  }

  @Post('queue/:entryId/request-cancellation')
  @HttpCode(200)
  requestCancellation(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string, @Param('entryId', uuid) entryId: string) {
    return this.queue.requestCancellation(user.userId, branchId, entryId);
  }

  @Put('queue/barbers/:barberId/order')
  reorder(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string,
    @Param('barberId', uuid) barberId: string, @Body() input: QueueReorderInput) {
    return this.queue.reorder(user.userId, branchId, input.entryIds, barberId);
  }

  @Post('queue/:entryId/complete')
  @HttpCode(200)
  complete(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string,
    @Param('entryId', uuid) entryId: string, @Body() input: CompleteVisitInput) {
    return this.queue.complete(user.userId, branchId, entryId, input);
  }

  @Put('queue/:entryId/no-show-flag')
  flag(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string,
    @Param('entryId', uuid) entryId: string, @Body() input: QueueFlagInput) {
    return this.queue.flag(user.userId, branchId, entryId, input.flagged);
  }

  @Post('queue/:entryId/:action')
  @HttpCode(200)
  @ApiParam({ name: 'action', enum: Object.values(queueActions) })
  action(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string,
    @Param('entryId', uuid) entryId: string, @Param('action', new ParseEnumPipe(queueActions)) action: typeof queueActions[keyof typeof queueActions],
    @Body() input: QueueActionInput) {
    return this.queue.act(user.userId, branchId, entryId, action, input.barberId, Boolean(input.force));
  }
}

@ApiTags('Customer live queue')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('customer/queue')
export class CustomerQueueController {
  constructor(private readonly queue: QueueService) {}

  @Get()
  mine(@CurrentUser() user: SignedInUser) {
    return this.queue.mine(user.userId);
  }

  @Get('history')
  history(@CurrentUser() user: SignedInUser,@Query() input:RangeInput) {
    return this.queue.history(user.userId,input);
  }

  @Post('branches/:branchId')
  join(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string, @Body() input: JoinQueueInput) {
    return this.queue.join(user.userId, branchId, input);
  }

  @Delete(':entryId')
  @HttpCode(204)
  leave(@CurrentUser() user: SignedInUser, @Param('entryId', uuid) entryId: string) {
    return this.queue.leave(user.userId, entryId);
  }

  @Put(':entryId/barber')
  changeBarber(@CurrentUser() user: SignedInUser, @Param('entryId', uuid) entryId: string, @Body() input: QueueBarberInput) {
    return this.queue.changeCustomerBarber(user.userId, entryId, input.barberId);
  }
}
