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
  AVATAR_FOLDER,
  CARD_IMAGE_MIN_SIZE,
  CUSTOMER_UPLOAD_FOLDERS,
  OWNER_SCOPED_FOLDERS,
  SELLER_UPLOAD_FOLDERS,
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

const FOLDERS_BY_ROLE: Record<Exclude<UserRole, 'ADMIN'>, readonly UploadFolder[]> = {
  SELLER: SELLER_UPLOAD_FOLDERS,
  CUSTOMER: CUSTOMER_UPLOAD_FOLDERS,
};

function imageTypeOf(content: Buffer): ImageType {
  const imageType = detectImageType(content);
  if (!imageType) throw new InvalidImageTypeError();
  return imageType;
}

const canUploadTo = (role: UserRole, folder: UploadFolder) =>
  role === 'ADMIN' || FOLDERS_BY_ROLE[role].includes(folder);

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

    const imageType = imageTypeOf(content);
    ensureMinimumSize(folder, content, imageType);
    return this.store(folderKeyOf(folder, uploaderId), content, imageType);
  }

  async uploadAvatar(userId: string, content: Buffer): Promise<StoredFile> {
    return this.store(`${AVATAR_FOLDER}/${userId}`, content, imageTypeOf(content));
  }

  private store(folderKey: string, content: Buffer, imageType: ImageType): Promise<StoredFile> {
    return this.storageProvider.upload({
      key: `${folderKey}/${randomUUID()}.${imageType.extension}`,
      content,
      contentType: imageType.mimeType,
    });
  }
}
