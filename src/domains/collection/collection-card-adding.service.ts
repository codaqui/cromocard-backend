import { CardNotFoundError } from '@/domains/catalog/catalog.errors';
import { CollectionCardStatus } from '@/generated/prisma/enums';
import type { Transaction, TransactionRunner } from '@/lib/transaction';

import { CardAlreadyInCollectionError } from './collection.errors';
import type { CollectionRepository } from './collection.repository';
import type { CollectionCardAddingRepository } from './collection-card-adding.repository';
import type { CardOwnerKey, MarkingScope } from './collection-card-marking.repository';
import type { AlbumAfterMarking } from './collection-card-marking.service';
import { type CardHolding, holdingOf, NOT_HELD } from './collection-card-state';
import { albumProgress } from './collection-progress';

export interface CollectionCardAddingServiceDeps {
  collections: Pick<CollectionRepository, 'findOrCreateByUserId'>;
  cards: CollectionCardAddingRepository;
  runInTransaction: TransactionRunner;
}

export type CollectionCard = CardHolding & { cardId: string };

export interface CardAddingResult {
  card: CollectionCard;
  album: AlbumAfterMarking | null;
}

interface AddingKey extends CardOwnerKey {
  collectionId: string;
}

const ADDED: CardHolding = { status: CollectionCardStatus.OWNED, quantity: 1 };

/** A carta faltante, excluída ou sem linha entra como possuída com 1 unidade; a que já está na coleção não soma (L2). */
function addedTo(current: CardHolding): CardHolding {
  if (current.status !== CollectionCardStatus.MISSING) throw new CardAlreadyInCollectionError();
  return ADDED;
}

export class CollectionCardAddingService {
  constructor(private readonly deps: CollectionCardAddingServiceDeps) {}

  /** Põe o álbum da carta na coleção, trava a linha dele, grava a carta e recalcula o progresso na mesma transação. */
  async add({ userId, cardId }: CardOwnerKey): Promise<CardAddingResult> {
    const { id: collectionId } = await this.deps.collections.findOrCreateByUserId(userId);
    return this.deps.runInTransaction(async (tx) => {
      const scope = await this.prepareAlbum({ userId, cardId, collectionId }, tx);
      const cardKey = { collectionId, cardId };
      const holding = addedTo(holdingOf(await this.deps.cards.findMarking(cardKey, tx)));
      await this.deps.cards.saveMarking(cardKey, holding, tx);
      const album = scope && (await this.recalculate(scope, tx));
      return { card: { cardId, ...holding }, album };
    });
  }

  async holding(key: CardOwnerKey): Promise<CollectionCard> {
    const held = await this.heldCards(key.userId, [key.cardId]);
    return { cardId: key.cardId, ...(held.get(key.cardId) ?? NOT_HELD) };
  }

  /** As cartas da lista que o cliente tem (possuídas ou repetidas), para a busca mostrar o selo (R5). */
  async heldCards(userId: string, cardIds: string[]): Promise<Map<string, CardHolding>> {
    if (cardIds.length === 0) return new Map();
    const rows = await this.deps.cards.findHeldCards(userId, cardIds);
    return new Map(rows.map(({ cardId, status, quantity }) => [cardId, { status, quantity }]));
  }

  private async prepareAlbum(key: AddingKey, tx: Transaction): Promise<MarkingScope | null> {
    const { cards } = this.deps;
    const card = await cards.findAddableCard(key.cardId, tx);
    if (!card) throw new CardNotFoundError();
    if (!card.albumId) return null;
    await cards.restoreUserAlbum({ collectionId: key.collectionId, albumId: card.albumId }, tx);
    const scope = await cards.lockScope(key, tx);
    if (!scope) throw new CardNotFoundError();
    return scope;
  }

  private async recalculate(scope: MarkingScope, tx: Transaction): Promise<AlbumAfterMarking> {
    const { cards } = this.deps;
    const counts = await cards.countAlbumCards(scope, tx);
    const progressPercentage = albumProgress(counts.owned, scope.totalCards);
    await cards.saveProgress(scope, progressPercentage, tx);
    return { albumId: scope.albumId, progressPercentage, counts };
  }
}
