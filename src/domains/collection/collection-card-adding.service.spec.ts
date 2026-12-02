import { beforeEach, describe, expect, it } from 'vitest';

import type { Transaction } from '@/lib/transaction';

import type { AlbumCardCounts, AlbumScope } from './collection-album-detail.repository';
import type {
  AddableCard,
  CollectionCardAddingRepository,
  HeldCard,
} from './collection-card-adding.repository';
import { CollectionCardAddingService } from './collection-card-adding.service';
import type {
  CardOwnerKey,
  CollectionCardKey,
  MarkingScope,
} from './collection-card-marking.repository';
import { type CardHolding, NOT_HELD, type StoredMarking } from './collection-card-state';

const TX = {} as Transaction;
const ANA = 'ana';
const BRUNO = 'bruno';
const COPA_2026 = 'copa-2026';
const COPA_2022 = 'copa-2022';
const TOTALS: Record<string, number> = { [COPA_2026]: 54, [COPA_2022]: 64 };
const REMOVED_AT = new Date('2026-11-30');

const collectionOf = (userId: string) => `colecao-${userId}`;
const keyOf = (collectionId: string, id: string) => `${collectionId}:${id}`;

interface UserAlbumRow {
  deleted: boolean;
  progress: number;
}

/** Banco em memória: as cartas que dá para adicionar, os álbuns de cada coleção e as marcações. */
class InMemoryCollections implements CollectionCardAddingRepository {
  addable = new Map<string, string | null>();
  userAlbums = new Map<string, UserAlbumRow>();
  markings = new Map<string, StoredMarking>();
  lockFails = false;

  findAddableCard(cardId: string): Promise<AddableCard | null> {
    const albumId = this.addable.get(cardId);
    return Promise.resolve(albumId === undefined ? null : { albumId });
  }

  restoreUserAlbum({ collectionId, albumId }: AlbumScope): Promise<void> {
    const key = keyOf(collectionId, albumId);
    const current = this.userAlbums.get(key);
    const progress = current && !current.deleted ? current.progress : 0;
    this.userAlbums.set(key, { deleted: false, progress });
    return Promise.resolve();
  }

  lockScope({ userId, cardId }: CardOwnerKey): Promise<MarkingScope | null> {
    const collectionId = collectionOf(userId);
    const albumId = this.addable.get(cardId);
    const active = albumId && !this.userAlbums.get(keyOf(collectionId, albumId))?.deleted;
    if (this.lockFails || !albumId || !active) return Promise.resolve(null);
    return Promise.resolve({ collectionId, albumId, totalCards: TOTALS[albumId] ?? 0 });
  }

  findMarking({ collectionId, cardId }: CollectionCardKey): Promise<StoredMarking | null> {
    return Promise.resolve(this.markings.get(keyOf(collectionId, cardId)) ?? null);
  }

  saveMarking({ collectionId, cardId }: CollectionCardKey, holding: CardHolding): Promise<void> {
    this.markings.set(keyOf(collectionId, cardId), { ...holding, deletedAt: null });
    return Promise.resolve();
  }

  countAlbumCards({ collectionId, albumId }: AlbumScope): Promise<AlbumCardCounts> {
    const holdings = [...this.addable]
      .filter(([, cardAlbum]) => cardAlbum === albumId)
      .map(([cardId]) => this.markings.get(keyOf(collectionId, cardId)))
      .map((marking) => (marking && !marking.deletedAt ? marking : NOT_HELD));
    const owned = holdings.filter(({ status }) => status !== 'MISSING').length;
    const duplicates = holdings.filter(({ status }) => status === 'DUPLICATE');
    return Promise.resolve({
      all: holdings.length,
      owned,
      missing: holdings.length - owned,
      duplicateCards: duplicates.length,
      extraCopies: duplicates.reduce((total, { quantity }) => total + quantity - 1, 0),
    });
  }

  saveProgress({ collectionId, albumId }: AlbumScope, progressPercentage: number): Promise<void> {
    this.userAlbums.set(keyOf(collectionId, albumId), {
      deleted: false,
      progress: progressPercentage,
    });
    return Promise.resolve();
  }

  findHeldCards(userId: string, cardIds: string[]): Promise<HeldCard[]> {
    const held = cardIds
      .map((cardId) => ({
        cardId,
        marking: this.markings.get(keyOf(collectionOf(userId), cardId)),
      }))
      .filter(({ marking }) => marking && !marking.deletedAt && marking.status !== 'MISSING')
      .map(({ cardId, marking }) => ({
        cardId,
        status: marking!.status,
        quantity: marking!.quantity,
      }));
    return Promise.resolve(held);
  }

  mark(userId: string, cardId: string, marking: Partial<StoredMarking>) {
    const stored: StoredMarking = { status: 'OWNED', quantity: 1, deletedAt: null, ...marking };
    this.markings.set(keyOf(collectionOf(userId), cardId), stored);
  }
}

const copaCard = (number: number) => `copa-2026-${String(number)}`;
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => from + index);

let repository: InMemoryCollections;
let service: CollectionCardAddingService;
let collectionsCreated: string[];

beforeEach(() => {
  repository = new InMemoryCollections();
  range(1, 54).forEach((number) => repository.addable.set(copaCard(number), COPA_2026));
  repository.addable.set('copa-2022-21', COPA_2022);
  repository.addable.set('copa-2022-22', COPA_2022);
  repository.addable.set('carta-avulsa', null);
  repository.userAlbums.set(keyOf(collectionOf(ANA), COPA_2026), {
    deleted: false,
    progress: 79.63,
  });
  range(1, 43).forEach((number) => repository.mark(ANA, copaCard(number), {}));
  collectionsCreated = [];
  service = new CollectionCardAddingService({
    collections: {
      findOrCreateByUserId: (userId) => {
        collectionsCreated.push(userId);
        return Promise.resolve({
          id: collectionOf(userId),
          owner: { name: userId, createdAt: new Date() },
        });
      },
    },
    cards: repository,
    runInTransaction: (work) => work(TX),
  });
});

const add = (userId: string, cardId: string, quantity = 1) =>
  service.add({ userId, cardId, quantity });
const markingOf = (userId: string, cardId: string) =>
  repository.markings.get(keyOf(collectionOf(userId), cardId));

describe('CollectionCardAddingService.add', () => {
  it('CA1: a carta fora da coleção entra como OWNED com 1 e o progresso do álbum sobe', async () => {
    const result = await add(ANA, copaCard(50));

    expect(result).toEqual({
      card: { cardId: copaCard(50), status: 'OWNED', quantity: 1 },
      album: {
        albumId: COPA_2026,
        progressPercentage: 81.48,
        counts: { all: 54, owned: 44, missing: 10, duplicateCards: 0, extraCopies: 0 },
      },
    });
    expect(markingOf(ANA, copaCard(50))).toEqual({ status: 'OWNED', quantity: 1, deletedAt: null });
    expect(repository.userAlbums.get(keyOf(collectionOf(ANA), COPA_2026))?.progress).toBe(81.48);
  });

  it('CA4: a carta com a linha excluída volta pela mesma linha, com 1 unidade', async () => {
    repository.mark(ANA, copaCard(50), { status: 'DUPLICATE', quantity: 3, deletedAt: REMOVED_AT });

    const result = await add(ANA, copaCard(50));

    expect(result.card).toEqual({ cardId: copaCard(50), status: 'OWNED', quantity: 1 });
    expect(markingOf(ANA, copaCard(50))).toEqual({ status: 'OWNED', quantity: 1, deletedAt: null });
  });

  it('CA10: a carta faltante é tratada como nova e passa a OWNED com 1', async () => {
    repository.mark(ANA, copaCard(50), { status: 'MISSING', quantity: 0 });

    const result = await add(ANA, copaCard(50));

    expect(result.card).toEqual({ cardId: copaCard(50), status: 'OWNED', quantity: 1 });
    expect(result.album?.counts.owned).toBe(44);
  });

  it.each([
    ['CA3: possuída com 1', { status: 'OWNED', quantity: 1 }],
    ['R5: repetida com 3', { status: 'DUPLICATE', quantity: 3 }],
  ] as const)('%s responde 409 e nada muda', async (_name, marking) => {
    repository.mark(ANA, copaCard(50), marking);

    await expect(add(ANA, copaCard(50))).rejects.toMatchObject({
      statusCode: 409,
      code: 'CARD_ALREADY_IN_COLLECTION',
    });
    expect(markingOf(ANA, copaCard(50))).toMatchObject(marking);
    expect(repository.userAlbums.get(keyOf(collectionOf(ANA), COPA_2026))?.progress).toBe(79.63);
  });

  it('CA11: a carta de um álbum fora da coleção põe o álbum na coleção com o progresso dela', async () => {
    const result = await add(ANA, 'copa-2022-21');

    expect(result.album).toEqual({
      albumId: COPA_2022,
      progressPercentage: 1.56,
      counts: { all: 2, owned: 1, missing: 1, duplicateCards: 0, extraCopies: 0 },
    });
    expect(repository.userAlbums.get(keyOf(collectionOf(ANA), COPA_2022))).toEqual({
      deleted: false,
      progress: 1.56,
    });
  });

  it('R10: o álbum removido volta só com a carta adicionada; as marcações antigas continuam excluídas', async () => {
    repository.userAlbums.set(keyOf(collectionOf(ANA), COPA_2022), { deleted: true, progress: 0 });
    repository.mark(ANA, 'copa-2022-22', {
      status: 'DUPLICATE',
      quantity: 2,
      deletedAt: REMOVED_AT,
    });

    const result = await add(ANA, 'copa-2022-21');

    expect(result.album?.counts).toEqual({
      all: 2,
      owned: 1,
      missing: 1,
      duplicateCards: 0,
      extraCopies: 0,
    });
    expect(markingOf(ANA, 'copa-2022-22')?.deletedAt).toEqual(REMOVED_AT);
  });

  it('R10: a carta avulsa entra na coleção sem álbum e sem progresso', async () => {
    const result = await add(ANA, 'carta-avulsa');

    expect(result).toEqual({
      card: { cardId: 'carta-avulsa', status: 'OWNED', quantity: 1 },
      album: null,
    });
    expect(markingOf(ANA, 'carta-avulsa')).toMatchObject({ status: 'OWNED', quantity: 1 });
  });

  it('CA5: a carta que não dá para adicionar responde 404 CARD_NOT_FOUND e nada é gravado', async () => {
    await expect(add(ANA, 'carta-em-rascunho')).rejects.toMatchObject({
      statusCode: 404,
      code: 'CARD_NOT_FOUND',
    });
    expect(repository.markings.has(keyOf(collectionOf(ANA), 'carta-em-rascunho'))).toBe(false);
  });

  it('R7: se o álbum some entre a inclusão e a trava, responde 404 sem gravar a carta', async () => {
    repository.lockFails = true;

    await expect(add(ANA, copaCard(50))).rejects.toMatchObject({ code: 'CARD_NOT_FOUND' });
    expect(markingOf(ANA, copaCard(50))).toBeUndefined();
  });

  it('R3: a primeira carta do cliente cria a coleção dele, sem mexer na de outro', async () => {
    const result = await add(BRUNO, copaCard(50));

    expect(collectionsCreated).toEqual([BRUNO]);
    expect(result.album?.counts).toEqual({
      all: 54,
      owned: 1,
      missing: 53,
      duplicateCards: 0,
      extraCopies: 0,
    });
    expect(markingOf(ANA, copaCard(50))).toBeUndefined();
  });
});

describe('CollectionCardAddingService.add com a quantidade (CCD036)', () => {
  it('CA1: com 2 unidades a carta entra como DUPLICATE, conta como repetida e o progresso sobe', async () => {
    const result = await add(ANA, copaCard(50), 2);

    expect(result.card).toEqual({ cardId: copaCard(50), status: 'DUPLICATE', quantity: 2 });
    expect(result.album).toMatchObject({
      progressPercentage: 81.48,
      counts: { owned: 44, duplicateCards: 1 },
    });
  });

  it('CA9: com 3 unidades a carta entra como DUPLICATE com 3', async () => {
    const result = await add(ANA, copaCard(50), 3);

    expect(markingOf(ANA, copaCard(50))).toEqual({
      status: 'DUPLICATE',
      quantity: 3,
      deletedAt: null,
    });
    expect(result.card.quantity).toBe(3);
  });

  it('R10: a linha excluída volta com o status e a quantidade novos', async () => {
    repository.mark(ANA, copaCard(50), { status: 'OWNED', quantity: 1, deletedAt: REMOVED_AT });

    await add(ANA, copaCard(50), 4);

    expect(markingOf(ANA, copaCard(50))).toEqual({
      status: 'DUPLICATE',
      quantity: 4,
      deletedAt: null,
    });
  });

  it('CA2: a carta que já está na coleção continua com 409, qualquer que seja a quantidade', async () => {
    await expect(add(ANA, copaCard(1), 3)).rejects.toMatchObject({
      code: 'CARD_ALREADY_IN_COLLECTION',
    });
    expect(markingOf(ANA, copaCard(1))).toMatchObject({ status: 'OWNED', quantity: 1 });
  });
});

describe('CollectionCardAddingService.holding', () => {
  it('CA12: a carta possuída vem com o status e a quantidade', async () => {
    repository.mark(ANA, copaCard(1), { status: 'DUPLICATE', quantity: 3 });

    expect(await service.holding({ userId: ANA, cardId: copaCard(1) })).toEqual({
      cardId: copaCard(1),
      status: 'DUPLICATE',
      quantity: 3,
    });
  });

  it('R12: a carta fora da coleção vem como MISSING com 0', async () => {
    expect(await service.holding({ userId: ANA, cardId: copaCard(50) })).toEqual({
      cardId: copaCard(50),
      status: 'MISSING',
      quantity: 0,
    });
  });
});

describe('CollectionCardAddingService.heldCards', () => {
  it('R5: só as possuídas e repetidas ativas do cliente entram no mapa', async () => {
    repository.mark(ANA, copaCard(44), { status: 'MISSING', quantity: 0 });
    repository.mark(ANA, copaCard(45), { deletedAt: REMOVED_AT });

    const held = await service.heldCards(ANA, [
      copaCard(1),
      copaCard(44),
      copaCard(45),
      copaCard(50),
    ]);

    expect([...held]).toEqual([[copaCard(1), { status: 'OWNED', quantity: 1 }]]);
  });

  it('R5: a lista vazia não consulta o banco', async () => {
    repository.findHeldCards = () => Promise.reject(new Error('não deveria consultar'));

    expect((await service.heldCards(ANA, [])).size).toBe(0);
  });
});
