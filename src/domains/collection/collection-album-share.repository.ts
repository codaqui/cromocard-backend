import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import { notDeleted } from '@/shared/utils/soft-delete';

import type { AlbumScope } from './collection-album-detail.repository';
import type { HighlightCandidate } from './collection-album-prices';

export interface AlbumShareRecord extends AlbumScope {
  title: string;
  coverUrl: string | null;
  totalCards: number;
  username: string | null;
  collectionPublic: boolean;
  showMissingOnShare: boolean;
  updatedAt: Date;
}

export interface CollectionAlbumShareRepository {
  findOwnAlbum(userId: string, albumId: string): Promise<AlbumShareRecord | null>;
  findSharedAlbum(username: string, albumId: string): Promise<AlbumShareRecord | null>;
  saveShowMissing(scope: AlbumScope, showMissingOnShare: boolean): Promise<Date>;
  findCardSummaries(cardIds: string[]): Promise<HighlightCandidate[]>;
}

const shareSelect = {
  collectionId: true,
  showMissingOnShare: true,
  updatedAt: true,
  album: { select: { id: true, title: true, coverUrl: true, totalCards: true } },
  collection: { select: { isPublic: true, user: { select: { username: true } } } },
} satisfies Prisma.UserAlbumSelect;

type ShareRow = Prisma.UserAlbumGetPayload<{ select: typeof shareSelect }>;

const toShareRecord = ({ album, collection, ...row }: ShareRow): AlbumShareRecord => ({
  collectionId: row.collectionId,
  albumId: album.id,
  title: album.title,
  coverUrl: album.coverUrl,
  totalCards: album.totalCards,
  username: collection.user.username,
  collectionPublic: collection.isPublic,
  showMissingOnShare: row.showMissingOnShare,
  updatedAt: row.updatedAt,
});

const activeAlbum = (albumId: string) => ({ albumId, ...notDeleted, album: notDeleted });

export class PrismaCollectionAlbumShareRepository implements CollectionAlbumShareRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findOwnAlbum(userId: string, albumId: string): Promise<AlbumShareRecord | null> {
    const found = await this.prisma.userAlbum.findFirst({
      where: { ...activeAlbum(albumId), collection: { userId, ...notDeleted } },
      select: shareSelect,
    });
    return found && toShareRecord(found);
  }

  /** Só a conta ativa abre o link: suspensa, bloqueada ou excluída conta como inexistente (L12). */
  async findSharedAlbum(username: string, albumId: string): Promise<AlbumShareRecord | null> {
    const owner = { username, status: 'ACTIVE', ...notDeleted } as const;
    const found = await this.prisma.userAlbum.findFirst({
      where: { ...activeAlbum(albumId), collection: { ...notDeleted, user: owner } },
      select: shareSelect,
    });
    return found && toShareRecord(found);
  }

  async saveShowMissing(
    { collectionId, albumId }: AlbumScope,
    showMissingOnShare: boolean,
  ): Promise<Date> {
    const { updatedAt } = await this.prisma.userAlbum.update({
      where: { collectionId_albumId: { collectionId, albumId } },
      data: { showMissingOnShare },
      select: { updatedAt: true },
    });
    return updatedAt;
  }

  async findCardSummaries(cardIds: string[]): Promise<HighlightCandidate[]> {
    const cards = await this.prisma.card.findMany({
      where: { id: { in: cardIds } },
      select: { id: true, name: true, number: true, frontImageUrl: true },
    });
    return cards.map(({ id, ...card }) => ({ cardId: id, ...card }));
  }
}
