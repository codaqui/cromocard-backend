import type { Prisma, PrismaClient } from '@/generated/prisma/client';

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

export interface CollectionAlbumsRepository {
  findAlbums(collectionId: string): Promise<CollectionAlbumRow[]>;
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
}
