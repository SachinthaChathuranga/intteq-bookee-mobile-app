import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthGuard, CurrentUser } from '../auth/auth.guard.js';
import type { SignedInUser } from '../auth/session.service.js';
import { BonusScheduleInput, PatchStaffInput, StaffContactLookupInput, StaffInput } from './team.inputs.js';
import { TeamService } from './team.service.js';

const uuid = new ParseUUIDPipe({ version: '4' });

@ApiTags('Owner team')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('owner')
export class TeamController {
  constructor(private readonly team: TeamService) {}

  @Get('team')
  list(@CurrentUser() user: SignedInUser) {
    return this.team.list(user.userId);
  }

  @Post('team/contact-lookup')
  @HttpCode(200)
  lookupContact(@CurrentUser() user:SignedInUser,@Body() input:StaffContactLookupInput) {
    return this.team.lookupContact(user.userId,input.identifier);
  }

  @Get('team/:staffId')
  detail(@CurrentUser() user: SignedInUser, @Param('staffId', uuid) staffId: string) {
    return this.team.detail(user.userId, staffId);
  }

  @Post('team')
  add(@CurrentUser() user: SignedInUser, @Body() input: StaffInput) {
    return this.team.add(user.userId, input);
  }

  @Patch('team/:staffId')
  edit(@CurrentUser() user: SignedInUser, @Param('staffId', uuid) staffId: string, @Body() input: PatchStaffInput) {
    return this.team.edit(user.userId, staffId, input);
  }

  @Delete('team/:staffId')
  @HttpCode(204)
  remove(@CurrentUser() user: SignedInUser, @Param('staffId', uuid) staffId: string) {
    return this.team.remove(user.userId, staffId);
  }

  @Post('team/:staffId/invite/renew')
  @HttpCode(200)
  renew(@CurrentUser() user: SignedInUser, @Param('staffId', uuid) staffId: string) {
    return this.team.renew(user.userId, staffId);
  }

  @Post('branches/:branchId/owner-barber')
  @HttpCode(200)
  ownerBarber(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string) {
    return this.team.enableOwnerBarber(user.userId, branchId);
  }

  @Get('bonus-tiers')
  bonusTiers(@CurrentUser() user: SignedInUser) {
    return this.team.bonusTiers(user.userId);
  }

  @Put('bonus-tiers')
  setBonusTiers(@CurrentUser() user: SignedInUser, @Body() input: BonusScheduleInput) {
    return this.team.setBonusTiers(user.userId, input.tiers);
  }
}

@ApiTags('Staff workspaces')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('salon/staff')
export class StaffMembershipController {
  constructor(private readonly team: TeamService) {}

  @Get('me')
  mine(@CurrentUser() user: SignedInUser) {
    return this.team.myMemberships(user.userId);
  }
}

@ApiTags('Staff invitations')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('staff-invitations')
export class StaffInvitationController {
  constructor(private readonly team: TeamService) {}

  @Get()
  list(@CurrentUser() user: SignedInUser) {
    return this.team.invitations(user.userId);
  }

  @Post(':staffId/accept')
  @HttpCode(204)
  accept(@CurrentUser() user: SignedInUser, @Param('staffId', uuid) staffId: string) {
    return this.team.decideInvitation(user.userId, staffId, true);
  }

  @Post(':staffId/decline')
  @HttpCode(204)
  decline(@CurrentUser() user: SignedInUser, @Param('staffId', uuid) staffId: string) {
    return this.team.decideInvitation(user.userId, staffId, false);
  }
}
