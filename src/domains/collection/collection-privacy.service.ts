import type { CollectionPrivacyRepository } from './collection-privacy.repository';
import type { UpdateCollectionPrivacyInput } from './collection.validator';

export interface CollectionPrivacy {
  isPublic: boolean;
}

const PRIVATE_BY_DEFAULT = false;

export class CollectionPrivacyService {
  constructor(private readonly repository: CollectionPrivacyRepository) {}

  async get(userId: string): Promise<CollectionPrivacy> {
    const isPublic = await this.repository.findIsPublic(userId);
    return { isPublic: isPublic ?? PRIVATE_BY_DEFAULT };
  }

  async update(
    userId: string,
    { isPublic }: UpdateCollectionPrivacyInput,
  ): Promise<CollectionPrivacy> {
    return { isPublic: await this.repository.saveIsPublic(userId, isPublic) };
  }

  async isCollectionVisibleTo(ownerId: string, viewerId: string | null): Promise<boolean> {
    if (ownerId === viewerId) return true;
    return (await this.get(ownerId)).isPublic;
  }
}
