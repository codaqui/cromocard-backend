import { createStorageProvider } from '@/providers/storage/storage.factory';
import type { DomainModule } from '@/shared/types/domain-module';

import { UploadsController } from './uploads.controller';
import { createUploadsRoutes } from './uploads.routes';
import { UploadsService } from './uploads.service';
import { registerUploadsDocs } from './uploads.swagger';

export const uploadsService = new UploadsService(createStorageProvider());
const uploadsController = new UploadsController(uploadsService);

export const uploadsModule: DomainModule = {
  basePath: '/uploads',
  router: createUploadsRoutes(uploadsController),
  registerDocs: registerUploadsDocs,
};

export { MissingFileError } from './uploads.errors';
export { detectImageType, type ImageType } from './image-type';
export { parseImageFiles, parseSingleFile } from './uploads.middleware';
export { ALLOWED_IMAGE_TYPES_LABEL, MAX_UPLOAD_SIZE_IN_MEGABYTES } from './uploads.validator';
