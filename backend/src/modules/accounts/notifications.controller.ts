import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsIn, IsString, Matches } from 'class-validator';
import { AuthGuard, CurrentUser } from '../auth/auth.guard.js';
import type { SignedInUser } from '../auth/session.service.js';
import { NotificationsService } from './notifications.service.js';

const uuid = new ParseUUIDPipe({ version:'4' });

class PushDeviceInput {
  @ApiProperty() @IsString() @Matches(/^(Expo|Exponent)PushToken\[[A-Za-z0-9_-]{8,128}\]$/)
  token!: string;

  @ApiProperty({ enum:['ios','android'] }) @IsIn(['ios','android'])
  platform!: 'ios'|'android';
}

@ApiTags('Mobile notifications')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications:NotificationsService) {}

  @Get()
  list(@CurrentUser() user:SignedInUser) {
    return this.notifications.inbox(user.userId);
  }

  @Put('devices')
  register(@CurrentUser() user:SignedInUser,@Body() input:PushDeviceInput) {
    return this.notifications.register(user.userId,input.token,input.platform);
  }

  @Delete('devices/:id')
  @HttpCode(204)
  remove(@CurrentUser() user:SignedInUser,@Param('id',uuid) id:string) {
    return this.notifications.remove(user.userId,id);
  }

  @Put(':id/read')
  @HttpCode(204)
  read(@CurrentUser() user:SignedInUser,@Param('id',uuid) id:string) {
    return this.notifications.markRead(user.userId,id);
  }
}
