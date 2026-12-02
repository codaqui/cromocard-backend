import {
  UserNotFoundError,
  UsernameTakenError,
  USERS_UNIQUE_INDEXES,
} from '@/domains/users/users.errors';
import { uniqueConstraintFields } from '@/shared/errors/unique-constraint';

import type { MyProfile, ProfileRepository } from './profile.repository';
import type { UpdateMeInput } from './profile.validator';

export type { MyProfile } from './profile.repository';

export interface AvatarStorage {
  uploadAvatar(userId: string, content: Buffer): Promise<{ url: string }>;
}

function rejectTakenUsername(error: unknown): never {
  const fields = uniqueConstraintFields(error, USERS_UNIQUE_INDEXES);
  if (fields.includes('username')) throw new UsernameTakenError();
  throw error;
}

export class ProfileService {
  constructor(
    private readonly repository: ProfileRepository,
    private readonly avatars: AvatarStorage,
  ) {}

  async getMe(userId: string): Promise<MyProfile> {
    const me = await this.repository.findMe(userId);
    if (!me) throw new UserNotFoundError();
    return me;
  }

  async updateMe(userId: string, input: UpdateMeInput): Promise<MyProfile> {
    await this.getMe(userId);
    return this.repository.updateMe(userId, input).catch(rejectTakenUsername);
  }

  async uploadAvatar(userId: string, content: Buffer): Promise<MyProfile> {
    await this.getMe(userId);
    const { url } = await this.avatars.uploadAvatar(userId, content);
    return this.repository.setAvatarUrl(userId, url);
  }

  async removeAvatar(userId: string): Promise<MyProfile> {
    await this.getMe(userId);
    return this.repository.setAvatarUrl(userId, null);
  }
}
