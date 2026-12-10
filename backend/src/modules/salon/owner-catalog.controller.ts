import {
  BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, UploadedFile,
  UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags, IntersectionType } from '@nestjs/swagger';
import { PickerImageInput } from '../accounts/mobile-profile.controller.js';
import { maxImageBytes, pickerImage } from '../accounts/mobile-profile.service.js';
import { AuthGuard, CurrentUser } from '../auth/auth.guard.js';
import type { SignedInUser } from '../auth/session.service.js';
import {
  BoolInput, CoverInput, CreateBranchInput, CreateServiceInput, GalleryTitleInput, PatchBranchInput, UpdateHoursInput,
} from './owner-catalog.inputs.js';
import { OwnerCatalogService } from './owner-catalog.service.js';

const uuid = new ParseUUIDPipe({ version: '4' });

class GalleryPickerInput extends IntersectionType(GalleryTitleInput, PickerImageInput) {}

@ApiTags('Owner catalog')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('owner')
export class OwnerCatalogController {
  constructor(private readonly catalog: OwnerCatalogService) {}

  @Get('branches')
  branches(@CurrentUser() user: SignedInUser) {
    return this.catalog.branches(user.userId);
  }

  @Get('branches/:branchId')
  branch(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string) {
    return this.catalog.branch(user.userId, branchId);
  }

  @Post('businesses/:businessId/branches')
  createBranch(@CurrentUser() user: SignedInUser, @Param('businessId', uuid) businessId: string, @Body() input: CreateBranchInput) {
    return this.catalog.createBranch(user.userId, businessId, input);
  }

  @Patch('branches/:branchId')
  patchBranch(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string, @Body() input: PatchBranchInput) {
    return this.catalog.patchBranch(user.userId, branchId, input);
  }

  @Put('branches/:branchId/hours')
  hours(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string, @Body() input: UpdateHoursInput) {
    return this.catalog.replaceHours(user.userId, branchId, input.hours);
  }

  @Put('branches/:branchId/open')
  open(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string, @Body() input: BoolInput) {
    return this.catalog.setOpen(user.userId, branchId, input.enabled);
  }

  @Put('branches/:branchId/online-bookings-paused')
  pause(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string, @Body() input: BoolInput) {
    return this.catalog.pause(user.userId, branchId, input.enabled);
  }

  @Delete('branches/:branchId')
  @HttpCode(204)
  archive(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string) {
    return this.catalog.archive(user.userId, branchId);
  }

  @Get('service-templates')
  templates(@CurrentUser() user: SignedInUser) {
    return this.catalog.templates(user.userId);
  }

  @Post('service-templates')
  createTemplate(@CurrentUser() user: SignedInUser, @Body() input: CreateServiceInput) {
    return this.catalog.createTemplate(user.userId, input);
  }

  @Put('service-templates/:templateId')
  updateTemplate(@CurrentUser() user: SignedInUser, @Param('templateId', uuid) templateId: string, @Body() input: CreateServiceInput) {
    return this.catalog.updateTemplate(user.userId, templateId, input);
  }

  @Delete('service-templates/:templateId')
  @HttpCode(204)
  archiveTemplate(@CurrentUser() user: SignedInUser, @Param('templateId', uuid) templateId: string) {
    return this.catalog.archiveTemplate(user.userId, templateId);
  }

  @Put('branches/:branchId/service-templates/:templateId')
  assignTemplate(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string,
    @Param('templateId', uuid) templateId: string, @Body() input: BoolInput) {
    return this.catalog.assignTemplate(user.userId, branchId, templateId, input.enabled);
  }

  @Put('branches/:branchId/services/:serviceId/enabled')
  serviceEnabled(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string,
    @Param('serviceId', uuid) serviceId: string, @Body() input: BoolInput) {
    return this.catalog.setServiceEnabled(user.userId, branchId, serviceId, input.enabled);
  }

  @Post('branches/:branchId/photos')
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', required: ['file', 'title'], properties: {
    file: { type: 'string', format: 'binary' }, title: { type: 'string', maxLength: 120 },
  } } })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: maxImageBytes, files: 1, fields: 1 } }))
  uploadPhoto(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string,
    @Body() input: GalleryTitleInput, @UploadedFile() file?: { buffer: Buffer }) {
    if (!file) throw new BadRequestException({ code: 'IMAGE_REQUIRED' });
    return this.catalog.uploadPhoto(user.userId, branchId, input.title, file.buffer);
  }

  @Post('branches/:branchId/photos/data')
  uploadPickerPhoto(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string, @Body() input: GalleryPickerInput) {
    return this.catalog.uploadPhoto(user.userId, branchId, input.title, pickerImage(input.imageData));
  }

  @Patch('branches/:branchId/photos/:photoId')
  titlePhoto(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string,
    @Param('photoId', uuid) photoId: string, @Body() input: GalleryTitleInput) {
    return this.catalog.titlePhoto(user.userId, branchId, photoId, input.title);
  }

  @Put('branches/:branchId/cover')
  cover(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string, @Body() input: CoverInput) {
    return this.catalog.cover(user.userId, branchId, input.photoId);
  }

  @Delete('branches/:branchId/photos/:photoId')
  @HttpCode(204)
  deletePhoto(@CurrentUser() user: SignedInUser, @Param('branchId', uuid) branchId: string, @Param('photoId', uuid) photoId: string) {
    return this.catalog.deletePhoto(user.userId, branchId, photoId);
  }
}
