import { randomUUID } from 'node:crypto';

import type { StorageProvider, StoredFile } from '@/providers/storage/storage.provider';
import type { UserRole } from '@/shared/types/authenticated-user';

import { type ImageDimensions, meetsMinimum, readImageDimensions } from './image-dimensions';
import { detectImageType, type ImageType } from './image-type';
import {
  ImageTooSmallError,
  InvalidImageTypeError,
  UploadFolderForbiddenError,
} from './uploads.errors';
import {
  CARD_IMAGE_MIN_SIZE,
  OWNER_SCOPED_FOLDERS,
  UPLOAD_FOLDERS_BY_ROLE,
  type UploadFolder,
} from './uploads.validator';

export interface ImageUpload {
  folder: UploadFolder;
  content: Buffer;
  uploaderId: string;
  uploaderRole: UserRole;
}

const folderKeyOf = (folder: UploadFolder, uploaderId: string) =>
  OWNER_SCOPED_FOLDERS.includes(folder) ? `${folder}/${uploaderId}` : folder;

const MIN_SIZE_BY_FOLDER: Partial<Record<UploadFolder, ImageDimensions>> = {
  cards: CARD_IMAGE_MIN_SIZE,
};

function ensureMinimumSize(folder: UploadFolder, content: Buffer, { mimeType }: ImageType) {
  const minimum = MIN_SIZE_BY_FOLDER[folder];
  if (!minimum) return;
  const size = readImageDimensions(content, mimeType);
  if (!size || !meetsMinimum(size, minimum)) throw new ImageTooSmallError(minimum);
}

const canUploadTo = (role: UserRole, folder: UploadFolder) =>
  role === 'ADMIN' || UPLOAD_FOLDERS_BY_ROLE[role].includes(folder);

export class UploadsService {
  constructor(private readonly storageProvider: StorageProvider) {}

  async uploadImage({
    folder,
    content,
    uploaderId,
    uploaderRole,
  }: ImageUpload): Promise<StoredFile> {
    if (!canUploadTo(uploaderRole, folder)) {
      throw new UploadFolderForbiddenError();
    }

    const imageType = detectImageType(content);

    if (!imageType) {
      throw new InvalidImageTypeError();
    }

    ensureMinimumSize(folder, content, imageType);

    return this.storageProvider.upload({
      key: `${folderKeyOf(folder, uploaderId)}/${randomUUID()}.${imageType.extension}`,
      content,
      contentType: imageType.mimeType,
    });
  }
}
