import type { CollectionCardStatus } from '@/generated/prisma/enums';
import type { Transaction, TransactionRunner } from '@/lib/transaction';

import { CollectionCardNotFoundError } from './collection.errors';
import type { AlbumCardCounts } from './collection-album-detail.repository';
import type {
  CardOwnerKey,
  CollectionCardMarkingRepository,
  MarkingScope,
} from './collection-card-marking.repository';
import {
  type CardHolding,
  decrement,
  holdingOf,
  markAs,
  removeAll,
  withQuantity,
} from './collection-card-state';
import type { UpdateCollectionCardBody } from './collection-card-marking.validator';
import { albumProgress } from './collection-progress';

export interface CollectionCardMarkingServiceDeps {
  markings: CollectionCardMarkingRepository;
  runInTransaction: TransactionRunner;
}

export interface AlbumAfterMarking {
  albumId: string;
  progressPercentage: number;
  counts: AlbumCardCounts;
}

export interface CardMarkingResult {
  card: CardHolding & { cardId: string };
  album: AlbumAfterMarking;
}

type HoldingChange = (current: CardHolding) => CardHolding;

export class CollectionCardMarkingService {
  constructor(private readonly deps: CollectionCardMarkingServiceDeps) {}

  update(key: CardOwnerKey, change: UpdateCollectionCardBody): Promise<CardMarkingResult> {
    return 'quantity' in change
      ? this.setQuantity(key, change.quantity)
      : this.mark(key, change.status);
  }

  mark(key: CardOwnerKey, status: CollectionCardStatus): Promise<CardMarkingResult> {
    return this.changeHolding(key, (current) => markAs(current, status));
  }

  setQuantity(key: CardOwnerKey, quantity: number): Promise<CardMarkingResult> {
    return this.changeHolding(key, (current) => withQuantity(current, quantity));
  }

  decrement(key: CardOwnerKey): Promise<CardMarkingResult> {
    return this.changeHolding(key, decrement);
  }

  remove(key: CardOwnerKey): Promise<CardMarkingResult> {
    return this.changeHolding(key, removeAll);
  }

  /** Trava o álbum, aplica a regra à carta, grava e recalcula o progresso na mesma transação (R9). */
  private changeHolding(key: CardOwnerKey, change: HoldingChange): Promise<CardMarkingResult> {
    return this.deps.runInTransaction(async (tx) => {
      const scope = await this.deps.markings.lockScope(key, tx);
      if (!scope) throw new CollectionCardNotFoundError();
      const cardKey = { collectionId: scope.collectionId, cardId: key.cardId };
      const holding = change(holdingOf(await this.deps.markings.findMarking(cardKey, tx)));
      await this.deps.markings.saveMarking(cardKey, holding, tx);
      return { card: { cardId: key.cardId, ...holding }, album: await this.recalculate(scope, tx) };
    });
  }

  private async recalculate(scope: MarkingScope, tx: Transaction): Promise<AlbumAfterMarking> {
    const { markings } = this.deps;
    const counts = await markings.countAlbumCards(scope, tx);
    const progressPercentage = albumProgress(counts.owned, scope.totalCards);
    await markings.saveProgress(scope, progressPercentage, tx);
    return { albumId: scope.albumId, progressPercentage, counts };
  }
}
