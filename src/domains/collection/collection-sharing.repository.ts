import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import { notDeleted } from '@/shared/utils/soft-delete';

export interface CollectionSharing {
  isPublic: boolean;
  shareLink: string | null;
  username: string | null;
}

export interface PublicCollection {
  id: string;
  isPublic: boolean;
}

export interface PublicOwner {
  id: string;
  username: string;
  collection: PublicCollection | null;
}

export interface CollectionSharingRepository {
  findSharing(collectionId: string): Promise<CollectionSharing>;
  setPublic(collectionId: string, isPublic: boolean): Promise<CollectionSharing>;
  saveShareLink(collectionId: string, shareLink: string): Promise<CollectionSharing>;
  findPublicOwner(username: string): Promise<PublicOwner | null>;
}

const sharingSelect = {
  isPublic: true,
  shareLink: true,
  user: { select: { username: true } },
} satisfies Prisma.CollectionSelect;

type SharingRow = Prisma.CollectionGetPayload<{ select: typeof sharingSelect }>;

const toSharing = ({ isPublic, shareLink, user }: SharingRow): CollectionSharing => ({
  isPublic,
  shareLink,
  username: user.username,
});

const ownerSelect = {
  id: true,
  username: true,
  collection: { select: { id: true, isPublic: true, deletedAt: true } },
} satisfies Prisma.UserSelect;

type OwnerRow = Prisma.UserGetPayload<{ select: typeof ownerSelect }>;

/** A coleção excluída conta como sem coleção: o perfil aparece sem os álbuns (L12). */
function activeCollectionOf({ collection }: OwnerRow): PublicCollection | null {
  if (!collection || collection.deletedAt) return null;
  return { id: collection.id, isPublic: collection.isPublic };
}

export class PrismaCollectionSharingRepository implements CollectionSharingRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findSharing(collectionId: string): Promise<CollectionSharing> {
    const row = await this.prisma.collection.findUniqueOrThrow({
      where: { id: collectionId },
      select: sharingSelect,
    });
    return toSharing(row);
  }

  async setPublic(collectionId: string, isPublic: boolean): Promise<CollectionSharing> {
    const row = await this.prisma.collection.update({
      where: { id: collectionId },
      data: { isPublic },
      select: sharingSelect,
    });
    return toSharing(row);
  }

  /** Um `share_link` igual em outra coleção é de um nome de usuário que mudou: ele é liberado antes. */
  async saveShareLink(collectionId: string, shareLink: string): Promise<CollectionSharing> {
    const [, row] = await this.prisma.$transaction([
      this.prisma.collection.updateMany({
        where: { shareLink, id: { not: collectionId } },
        data: { shareLink: null },
      }),
      this.prisma.collection.update({
        where: { id: collectionId },
        data: { shareLink },
        select: sharingSelect,
      }),
    ]);
    return toSharing(row);
  }

  async findPublicOwner(username: string): Promise<PublicOwner | null> {
    const owner = await this.prisma.user.findFirst({
      where: { username, status: 'ACTIVE', ...notDeleted },
      select: ownerSelect,
    });
    if (!owner?.username) return null;
    return { id: owner.id, username: owner.username, collection: activeCollectionOf(owner) };
  }
}
