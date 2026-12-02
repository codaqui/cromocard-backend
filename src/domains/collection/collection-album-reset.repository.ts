import type { Transaction } from '@/lib/transaction';

import {
  type AlbumCardCounts,
  type AlbumScope,
  countAlbumCards,
} from './collection-album-detail.repository';

export interface AlbumOwnerKey {
  userId: string;
  albumId: string;
}

export interface CollectionAlbumResetRepository {
  lockAlbum(key: AlbumOwnerKey, tx: Transaction): Promise<AlbumScope | null>;
  countAlbumCards(scope: AlbumScope, tx: Transaction): Promise<AlbumCardCounts>;
  softDeleteMarkings(scope: AlbumScope, tx: Transaction): Promise<number>;
  resetProgress(scope: AlbumScope, tx: Transaction): Promise<void>;
}

export class PrismaCollectionAlbumResetRepository implements CollectionAlbumResetRepository {
  /**
   * O álbum ativo na coleção ativa do cliente, com a linha de `user_albums` travada até o fim da transação, a mesma
   * trava da marcação (CCD014): um reset e uma marcação do mesmo álbum não se cruzam.
   */
  async lockAlbum({ userId, albumId }: AlbumOwnerKey, tx: Transaction): Promise<AlbumScope | null> {
    const [scope] = await tx.$queryRaw<AlbumScope[]>`
      SELECT ua.collection_id::text AS "collectionId", ua.album_id::text AS "albumId"
        FROM user_albums ua
        JOIN albums a ON a.id = ua.album_id AND a.deleted_at IS NULL
        JOIN collections col ON col.id = ua.collection_id
                            AND col.deleted_at IS NULL
                            AND col.user_id = ${userId}::uuid
       WHERE ua.album_id = ${albumId}::uuid AND ua.deleted_at IS NULL
         FOR UPDATE OF ua`;
    return scope ?? null;
  }

  countAlbumCards(scope: AlbumScope, tx: Transaction): Promise<AlbumCardCounts> {
    return countAlbumCards(tx, scope);
  }

  /** Exclusão lógica (ADR-015) das marcações das cartas do álbum, só na coleção do cliente (R4–R6). */
  async softDeleteMarkings(
    { collectionId, albumId }: AlbumScope,
    tx: Transaction,
  ): Promise<number> {
    const { count } = await tx.collectionCard.updateMany({
      where: { collectionId, deletedAt: null, card: { albumId } },
      data: { deletedAt: new Date() },
    });
    return count;
  }

  async resetProgress({ collectionId, albumId }: AlbumScope, tx: Transaction): Promise<void> {
    await tx.userAlbum.update({
      where: { collectionId_albumId: { collectionId, albumId } },
      data: { progressPercentage: 0 },
    });
  }
}
