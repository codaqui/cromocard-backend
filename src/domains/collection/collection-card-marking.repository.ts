import { visibleCardSql } from '@/domains/catalog/card-options/card-options.module';
import { Prisma } from '@/generated/prisma/client';
import type { Transaction } from '@/lib/transaction';

import {
  type AlbumCardCounts,
  type AlbumScope,
  countAlbumCards,
} from './collection-album-detail.repository';
import type { CardHolding, StoredMarking } from './collection-card-state';

export interface MarkingScope extends AlbumScope {
  totalCards: number;
}

export interface CardOwnerKey {
  userId: string;
  cardId: string;
}

export interface CollectionCardKey {
  collectionId: string;
  cardId: string;
}

export interface CollectionCardMarkingRepository {
  lockScope(key: CardOwnerKey, tx: Transaction): Promise<MarkingScope | null>;
  findMarking(key: CollectionCardKey, tx: Transaction): Promise<StoredMarking | null>;
  saveMarking(key: CollectionCardKey, holding: CardHolding, tx: Transaction): Promise<void>;
  countAlbumCards(scope: AlbumScope, tx: Transaction): Promise<AlbumCardCounts>;
  saveProgress(scope: AlbumScope, progressPercentage: number, tx: Transaction): Promise<void>;
}

const uniqueKey = (key: CollectionCardKey) => ({ collectionId_cardId: key });

export class PrismaCollectionCardMarkingRepository implements CollectionCardMarkingRepository {
  /**
   * A carta vale se está publicada num álbum ativo da coleção ativa do cliente (L11); a linha do álbum na coleção fica
   * travada até o fim da transação, para duas marcações no mesmo álbum não recalcularem o progresso ao mesmo tempo.
   */
  async lockScope({ userId, cardId }: CardOwnerKey, tx: Transaction): Promise<MarkingScope | null> {
    const [scope] = await tx.$queryRaw<MarkingScope[]>`
      SELECT ua.collection_id::text AS "collectionId", ua.album_id::text AS "albumId",
             a.total_cards AS "totalCards"
        FROM cards c
        JOIN albums a ON a.id = c.album_id AND a.deleted_at IS NULL
        JOIN user_albums ua ON ua.album_id = a.id AND ua.deleted_at IS NULL
        JOIN collections col ON col.id = ua.collection_id
                            AND col.deleted_at IS NULL
                            AND col.user_id = ${userId}::uuid
       WHERE c.id = ${cardId}::uuid AND ${visibleCardSql('c')}
         FOR UPDATE OF ua`;
    return scope ?? null;
  }

  findMarking(key: CollectionCardKey, tx: Transaction): Promise<StoredMarking | null> {
    return tx.collectionCard.findUnique({
      where: uniqueKey(key),
      select: { status: true, quantity: true, deletedAt: true },
    });
  }

  /** Marcar de novo uma carta excluída restaura a mesma linha, sem criar outra (ADR-015, item 7). */
  async saveMarking(key: CollectionCardKey, holding: CardHolding, tx: Transaction): Promise<void> {
    await tx.collectionCard.upsert({
      where: uniqueKey(key),
      create: { ...key, ...holding },
      update: { ...holding, deletedAt: null },
    });
  }

  countAlbumCards(scope: AlbumScope, tx: Transaction): Promise<AlbumCardCounts> {
    return countAlbumCards(tx, scope);
  }

  async saveProgress(
    { collectionId, albumId }: AlbumScope,
    progressPercentage: number,
    tx: Transaction,
  ): Promise<void> {
    await tx.userAlbum.update({
      where: { collectionId_albumId: { collectionId, albumId } },
      data: { progressPercentage: new Prisma.Decimal(progressPercentage) },
    });
  }
}
