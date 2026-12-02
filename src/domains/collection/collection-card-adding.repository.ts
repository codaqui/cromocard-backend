import { findableCardWhere } from '@/domains/catalog/card-options/card-options.module';
import type { PrismaClient } from '@/generated/prisma/client';
import type { Transaction } from '@/lib/transaction';
import { notDeleted } from '@/shared/utils/soft-delete';

import type { AlbumScope } from './collection-album-detail.repository';
import {
  type CollectionCardMarkingRepository,
  PrismaCollectionCardMarkingRepository,
} from './collection-card-marking.repository';
import type { CardHolding } from './collection-card-state';
import { OWNED_STATUSES } from './collection.repository';

export interface AddableCard {
  albumId: string | null;
}

export interface HeldCard extends CardHolding {
  cardId: string;
}

type MarkingSteps =
  'lockScope' | 'findMarking' | 'saveMarking' | 'countAlbumCards' | 'saveProgress';

export interface CollectionCardAddingRepository extends Pick<
  CollectionCardMarkingRepository,
  MarkingSteps
> {
  findAddableCard(cardId: string, tx: Transaction): Promise<AddableCard | null>;
  restoreUserAlbum(scope: AlbumScope, tx: Transaction): Promise<void>;
  findHeldCards(userId: string, cardIds: string[]): Promise<HeldCard[]>;
}

export class PrismaCollectionCardAddingRepository
  extends PrismaCollectionCardMarkingRepository
  implements CollectionCardAddingRepository
{
  constructor(private readonly prisma: PrismaClient) {
    super();
  }

  findAddableCard(cardId: string, tx: Transaction): Promise<AddableCard | null> {
    return tx.card.findFirst({
      where: { id: cardId, ...findableCardWhere },
      select: { albumId: true },
    });
  }

  /**
   * O álbum removido volta com 0% e sem as marcações antigas (CCD011, R9); o que nunca esteve na coleção entra.
   * O `skipDuplicates` evita que duas inclusões ao mesmo tempo derrubem a transação pela chave única.
   */
  async restoreUserAlbum(scope: AlbumScope, tx: Transaction): Promise<void> {
    await tx.userAlbum.updateMany({
      where: { ...scope, deletedAt: { not: null } },
      data: { deletedAt: null, progressPercentage: 0 },
    });
    await tx.userAlbum.createMany({ data: [scope], skipDuplicates: true });
  }

  findHeldCards(userId: string, cardIds: string[]): Promise<HeldCard[]> {
    return this.prisma.collectionCard.findMany({
      where: {
        cardId: { in: cardIds },
        ...notDeleted,
        status: { in: OWNED_STATUSES },
        collection: { userId, ...notDeleted },
      },
      select: { cardId: true, status: true, quantity: true },
    });
  }
}
