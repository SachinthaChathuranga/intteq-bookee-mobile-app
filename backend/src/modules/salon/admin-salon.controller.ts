import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, Length, Matches } from 'class-validator';
import { SuperAdminGuard } from '../accounts/admin-account-deletion.controller.js';
import { AuthGuard, CurrentUser } from '../auth/auth.guard.js';
import { BusinessInput } from '../auth/inputs.js';
import type { SignedInUser } from '../auth/session.service.js';
import { AdminSalonService } from './admin-salon.service.js';

const uuid = new ParseUUIDPipe({ version:'4' });
const statuses = ['PENDING','PUBLISHED','ON_HOLD','REJECTED'] as const;
const actions = ['accept','hold','resume','reject'] as const;

class SalonStatusQuery {
  @ApiPropertyOptional({ enum:statuses }) @IsOptional() @IsIn(statuses)
  status?: typeof statuses[number];
}

class CreateAdminSalonInput extends BusinessInput {
  @ApiProperty({ maxLength:120 }) @IsString() @Length(1,120) @Matches(/\S/)
  ownerName!: string;

  @ApiProperty() @IsString() @Length(1,32)
  ownerPhone!: string;
}

class SalonActionInput {
  @ApiProperty({ enum:actions }) @IsIn(actions)
  action!: typeof actions[number];
}

class SalonNameInput {
  @ApiProperty({ maxLength:120 }) @IsString() @Length(1,120) @Matches(/\S/)
  name!: string;
}

@ApiTags('Super Admin salons')
@ApiBearerAuth()
@UseGuards(AuthGuard,SuperAdminGuard)
@Controller('admin/salons')
export class AdminSalonController {
  constructor(private readonly salons:AdminSalonService) {}

  @Get()
  list(@Query() input:SalonStatusQuery) {
    return this.salons.list(input.status);
  }

  @Post()
  create(@CurrentUser() user:SignedInUser,@Body() input:CreateAdminSalonInput) {
    return this.salons.create(user.userId,input.ownerName,input.ownerPhone,input);
  }

  @Post(':businessId/decision')
  @HttpCode(200)
  decision(@CurrentUser() user:SignedInUser,@Param('businessId',uuid) id:string,@Body() input:SalonActionInput) {
    return this.salons.decision(user.userId,id,input.action);
  }

  @Patch(':businessId/name')
  rename(@CurrentUser() user:SignedInUser,@Param('businessId',uuid) id:string,@Body() input:SalonNameInput) {
    return this.salons.rename(user.userId,id,input.name);
  }
}
