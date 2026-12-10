import {
  Body,
  Controller,
  HttpCode,
  Post,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { AnyFilesInterceptor } from '@nestjs/platform-express';
import { ApplicationsService, UploadedAudioFile } from './applications.service';

@Controller('api/applications')
export class ApplicationsController {
  constructor(private readonly applicationsService: ApplicationsService) {}

  @Post()
  @HttpCode(200)
  @UseInterceptors(AnyFilesInterceptor())
  async createApplication(
    @Body('application') rawApplication: unknown,
    @UploadedFiles() files: UploadedAudioFile[] = [],
  ) {
    return this.applicationsService.submitApplication(rawApplication, files);
  }
}

