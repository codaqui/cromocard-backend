import type { Prisma, PrismaClient } from '@/generated/prisma/client';

import { notDeleted } from '@/shared/utils/soft-delete';

import { activeAlbumsOf } from './collection.repository';

const collectionAlbumSelect = {
  albumId: true,
  progressPercentage: true,
  createdAt: true,
  album: {
    select: {
      title: true,
      coverUrl: true,
      publisher: true,
      description: true,
      year: true,
      totalCards: true,
      category: { select: { id: true, name: true } },
    },
  },
} satisfies Prisma.UserAlbumSelect;

export type CollectionAlbumRow = Prisma.UserAlbumGetPayload<{
  select: typeof collectionAlbumSelect;
}>;

export interface AlbumRemoval {
  collectionId: string;
  albumId: string;
  removedAt: Date;
}

export interface CollectionAlbumsRepository {
  findAlbums(collectionId: string): Promise<CollectionAlbumRow[]>;
  removeAlbum(removal: AlbumRemoval): Promise<boolean>;
}

export class PrismaCollectionAlbumsRepository implements CollectionAlbumsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  findAlbums(collectionId: string): Promise<CollectionAlbumRow[]> {
    return this.prisma.userAlbum.findMany({
      where: activeAlbumsOf(collectionId),
      select: collectionAlbumSelect,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  }

  /** O update condicional decide sozinho: duas remoções ao mesmo tempo não passam as duas. */
  removeAlbum({ collectionId, albumId, removedAt }: AlbumRemoval): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.userAlbum.updateMany({
        where: { collectionId, albumId, ...notDeleted },
        data: { deletedAt: removedAt, progressPercentage: 0 },
      });
      if (count === 0) return false;
      await tx.collectionCard.updateMany({
        where: { collectionId, card: { albumId }, ...notDeleted },
        data: { deletedAt: removedAt },
      });
      return true;
    });
  }
}
