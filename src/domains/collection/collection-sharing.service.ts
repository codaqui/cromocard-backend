import type {
  CollectionSharing,
  CollectionSharingRepository,
} from './collection-sharing.repository';
import { CollectionPrivateError, UsernameRequiredError } from './collection.errors';
import type { CollectionRepository } from './collection.repository';
import type { UpdateCollectionPrivacyInput } from './collection.validator';

export interface CollectionSharingServiceDeps {
  collections: Pick<CollectionRepository, 'findOrCreateByUserId'>;
  sharing: Omit<CollectionSharingRepository, 'findPublicOwner'>;
}

/** O compartilhamento da coleção pelo dono: coleção pública (R8) e o link `/u/<nome de usuário>` (R3, L2). */
export class CollectionSharingService {
  constructor(private readonly deps: CollectionSharingServiceDeps) {}

  async getSharing(userId: string): Promise<CollectionSharing> {
    return this.deps.sharing.findSharing(await this.collectionIdOf(userId));
  }

  async updateSharing(
    userId: string,
    { isPublic }: UpdateCollectionPrivacyInput,
  ): Promise<CollectionSharing> {
    return this.deps.sharing.setPublic(await this.collectionIdOf(userId), isPublic);
  }

  /** Grava o nome de usuário atual a cada geração: o mesmo link de novo (CA2) e corrigido se o nome mudou. */
  async generateShareLink(userId: string): Promise<CollectionSharing> {
    const collectionId = await this.collectionIdOf(userId);
    const { isPublic, username } = await this.deps.sharing.findSharing(collectionId);
    if (!username) throw new UsernameRequiredError();
    if (!isPublic) throw new CollectionPrivateError();
    return this.deps.sharing.saveShareLink(collectionId, username);
  }

  private async collectionIdOf(userId: string): Promise<string> {
    const { id } = await this.deps.collections.findOrCreateByUserId(userId);
    return id;
  }
}
