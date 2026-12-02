import { StoreNameNotEditableError } from './seller-profile.errors';
import type { SellerProfileRecord, SellerProfileRepository } from './seller-profile.repository';
import type { UpdateSellerProfileInput } from './seller-profile.validator';
import { UserNotFoundError } from './users.errors';

export interface SellerProfile {
  storeName: string;
  storeNameEditable: boolean;
  username: string | null;
  bio: string | null;
  avatarUrl: string | null;
}

const toSellerProfile = (record: SellerProfileRecord): SellerProfile => ({
  storeName: record.tradeName ?? record.name,
  storeNameEditable: record.isVerified,
  username: record.username,
  bio: record.bio,
  avatarUrl: record.avatarUrl,
});

export class SellerProfileService {
  constructor(private readonly repository: SellerProfileRepository) {}

  async get(userId: string): Promise<SellerProfile> {
    return toSellerProfile(await this.findRecord(userId));
  }

  async update(userId: string, input: UpdateSellerProfileInput): Promise<SellerProfile> {
    const record = await this.findRecord(userId);
    const { storeName, ...profile } = input;
    if (storeName !== undefined && !record.isVerified) throw new StoreNameNotEditableError();
    await this.repository.update(userId, { ...profile, tradeName: storeName });
    return this.get(userId);
  }

  private async findRecord(userId: string): Promise<SellerProfileRecord> {
    const record = await this.repository.find(userId);
    if (!record) throw new UserNotFoundError();
    return record;
  }
}
