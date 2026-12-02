import { beforeEach, describe, expect, it } from 'vitest';

import type { Transaction } from '@/lib/transaction';

import type { AlbumCardCounts, AlbumScope } from './collection-album-detail.repository';
import type {
  CardOwnerKey,
  CollectionCardKey,
  CollectionCardMarkingRepository,
  MarkingScope,
} from './collection-card-marking.repository';
import { CollectionCardMarkingService } from './collection-card-marking.service';
import { type CardHolding, NOT_HELD, type StoredMarking } from './collection-card-state';

const TX = {} as Transaction;
const ANA = 'ana';
const BRUNO = 'bruno';
const COPA = 'copa';
const TOTAL_CARDS = 54;
const OWNED_ONE: CardHolding = { status: 'OWNED', quantity: 1 };

interface FakeCard {
  id: string;
  albumId: string | null;
}

/** Banco em memória: só a carta publicada de um álbum da coleção do cliente é marcada, e as contagens vêm das linhas. */
class InMemoryMarkings implements CollectionCardMarkingRepository {
  cards: FakeCard[] = [];
  collections = new Map<string, string>([
    [ANA, 'colecao-ana'],
    [BRUNO, 'colecao-bruno'],
  ]);
  albumsInCollection = new Set<string>(['colecao-ana:copa', 'colecao-bruno:copa']);
  markings = new Map<string, StoredMarking>();
  progress = new Map<string, number>();

  lockScope(key: CardOwnerKey): Promise<MarkingScope | null> {
    const collectionId = this.collections.get(key.userId);
    const albumId = this.cards.find(({ id }) => id === key.cardId)?.albumId;
    const inCollection =
      albumId && this.albumsInCollection.has(`${String(collectionId)}:${albumId}`);
    return Promise.resolve(
      collectionId && albumId && inCollection
        ? { collectionId, albumId, totalCards: TOTAL_CARDS }
        : null,
    );
  }

  findMarking({ collectionId, cardId }: CollectionCardKey): Promise<StoredMarking | null> {
    return Promise.resolve(this.markings.get(`${collectionId}:${cardId}`) ?? null);
  }

  saveMarking({ collectionId, cardId }: CollectionCardKey, holding: CardHolding): Promise<void> {
    this.markings.set(`${collectionId}:${cardId}`, { ...holding, deletedAt: null });
    return Promise.resolve();
  }

  countAlbumCards({ collectionId, albumId }: AlbumScope): Promise<AlbumCardCounts> {
    const holdings = this.cards
      .filter((card) => card.albumId === albumId)
      .map(({ id }) => this.markings.get(`${collectionId}:${id}`))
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
    this.progress.set(`${collectionId}:${albumId}`, progressPercentage);
    return Promise.resolve();
  }

  mark(collectionCardKey: string, holding: CardHolding) {
    this.markings.set(collectionCardKey, { ...holding, deletedAt: null });
  }
}

const cardId = (number: number) => `carta-${String(number)}`;
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => from + index);

let repository: InMemoryMarkings;
let service: CollectionCardMarkingService;

beforeEach(() => {
  repository = new InMemoryMarkings();
  repository.cards = [
    ...range(1, TOTAL_CARDS).map((number) => ({ id: cardId(number), albumId: COPA })),
    { id: 'carta-de-outro-album', albumId: 'destinos' },
    { id: 'carta-avulsa', albumId: null },
  ];
  range(1, 43)
    .filter((number) => number !== 9)
    .forEach((number) => repository.mark(`colecao-ana:${cardId(number)}`, OWNED_ONE));
  repository.mark(`colecao-ana:${cardId(44)}`, { status: 'DUPLICATE', quantity: 3 });
  service = new CollectionCardMarkingService({
    markings: repository,
    runInTransaction: (work) => work(TX),
  });
});

describe('CollectionCardMarkingService.mark', () => {
  it('CA1: Possuo na #09 de 54 com 43 possuídas grava OWNED, progresso 81,48 e as contagens', async () => {
    const result = await service.mark({ userId: ANA, cardId: cardId(9) }, 'OWNED');

    expect(result).toEqual({
      card: { cardId: cardId(9), status: 'OWNED', quantity: 1 },
      album: {
        albumId: COPA,
        progressPercentage: 81.48,
        counts: { all: 54, owned: 44, missing: 10, duplicateCards: 1, extraCopies: 2 },
      },
    });
    expect(repository.markings.get('colecao-ana:carta-9')).toMatchObject({
      status: 'OWNED',
      quantity: 1,
    });
    expect(repository.progress.get('colecao-ana:copa')).toBe(81.48);
  });

  it('CA2: marcar a carta com a linha excluída restaura a mesma linha com OWNED', async () => {
    repository.markings.set('colecao-ana:carta-9', {
      status: 'DUPLICATE',
      quantity: 3,
      deletedAt: new Date('2026-11-30'),
    });

    const result = await service.mark({ userId: ANA, cardId: cardId(9) }, 'OWNED');

    expect(result.card).toEqual({ cardId: cardId(9), status: 'OWNED', quantity: 1 });
    expect(repository.markings.get('colecao-ana:carta-9')).toEqual({
      status: 'OWNED',
      quantity: 1,
      deletedAt: null,
    });
  });

  it('CA3: Falta na possuída grava MISSING com 0 e o progresso cai', async () => {
    const result = await service.mark({ userId: ANA, cardId: cardId(1) }, 'MISSING');

    expect(result.card).toEqual({ cardId: cardId(1), status: 'MISSING', quantity: 0 });
    expect(result.album.progressPercentage).toBe(77.78);
    expect(result.album.counts.owned).toBe(42);
  });

  it('CA6: Repetida na faltante fica DUPLICATE com 2 e o progresso sobe', async () => {
    const result = await service.mark({ userId: ANA, cardId: cardId(9) }, 'DUPLICATE');

    expect(result.card).toEqual({ cardId: cardId(9), status: 'DUPLICATE', quantity: 2 });
    expect(result.album).toMatchObject({
      progressPercentage: 81.48,
      counts: { duplicateCards: 2 },
    });
  });

  it('R14: Possuo na carta já possuída responde 422 e nada é gravado', async () => {
    await expect(service.mark({ userId: ANA, cardId: cardId(1) }, 'OWNED')).rejects.toMatchObject({
      statusCode: 422,
      code: 'CARD_STATUS_UNCHANGED',
    });
    expect(repository.progress.size).toBe(0);
  });

  it('R5: Falta na carta nunca marcada responde 422, sem criar linha', async () => {
    await expect(
      service.mark({ userId: ANA, cardId: cardId(50) }, 'MISSING'),
    ).rejects.toMatchObject({
      code: 'CARD_STATUS_UNCHANGED',
    });
    expect(repository.markings.has('colecao-ana:carta-50')).toBe(false);
  });

  it.each([
    ['CA13: carta de álbum fora da coleção', 'carta-de-outro-album'],
    ['L11: carta avulsa', 'carta-avulsa'],
    ['R1: carta que não existe', 'carta-inexistente'],
  ])('%s responde 404 COLLECTION_CARD_NOT_FOUND e nada é gravado', async (_name, id) => {
    await expect(service.mark({ userId: ANA, cardId: id }, 'OWNED')).rejects.toMatchObject({
      statusCode: 404,
      code: 'COLLECTION_CARD_NOT_FOUND',
    });
    expect(repository.markings.has(`colecao-ana:${id}`)).toBe(false);
  });

  it('CA8: a marcação do primeiro cliente não muda a coleção do segundo', async () => {
    await service.mark({ userId: ANA, cardId: cardId(9) }, 'OWNED');
    const result = await service.mark({ userId: BRUNO, cardId: cardId(9) }, 'DUPLICATE');

    expect(result.album.counts).toEqual({
      all: 54,
      owned: 1,
      missing: 53,
      duplicateCards: 1,
      extraCopies: 1,
    });
    expect(repository.markings.get('colecao-ana:carta-9')).toMatchObject({ status: 'OWNED' });
  });
});

describe('CollectionCardMarkingService.update (CCD017)', () => {
  it('CA1 e CA6: a quantidade 2 na possuída grava DUPLICATE com 2, sem mudar o progresso', async () => {
    const result = await service.update({ userId: ANA, cardId: cardId(1) }, { quantity: 2 });

    expect(result.card).toEqual({ cardId: cardId(1), status: 'DUPLICATE', quantity: 2 });
    expect(result.album).toMatchObject({
      progressPercentage: 79.63,
      counts: { duplicateCards: 2 },
    });
    expect(repository.markings.get('colecao-ana:carta-1')).toMatchObject({ quantity: 2 });
  });

  it('CCD014: o status continua indo pela marcação', async () => {
    const result = await service.update({ userId: ANA, cardId: cardId(9) }, { status: 'OWNED' });

    expect(result.card).toEqual({ cardId: cardId(9), status: 'OWNED', quantity: 1 });
  });

  it('CA7: a quantidade numa carta nunca marcada responde 422 CARD_NOT_OWNED, sem gravar', async () => {
    await expect(
      service.update({ userId: ANA, cardId: cardId(50) }, { quantity: 2 }),
    ).rejects.toMatchObject({ statusCode: 422, code: 'CARD_NOT_OWNED' });
    expect(repository.markings.has('colecao-ana:carta-50')).toBe(false);
  });

  it('CA3: a carta de álbum fora da coleção responde 404', async () => {
    await expect(
      service.update({ userId: ANA, cardId: 'carta-de-outro-album' }, { quantity: 2 }),
    ).rejects.toMatchObject({ statusCode: 404, code: 'COLLECTION_CARD_NOT_FOUND' });
  });
});

describe('CollectionCardMarkingService.decrement e remove (CCD018)', () => {
  it('CA2: o "−" na possuída com 1 de 44 possuídas grava MISSING com 0 e o progresso cai para 79,63', async () => {
    await service.mark({ userId: ANA, cardId: cardId(9) }, 'OWNED');

    const result = await service.decrement({ userId: ANA, cardId: cardId(9) });

    expect(result.card).toEqual({ cardId: cardId(9), status: 'MISSING', quantity: 0 });
    expect(result.album.progressPercentage).toBe(79.63);
    expect(repository.markings.get('colecao-ana:carta-9')).toEqual({
      status: 'MISSING',
      quantity: 0,
      deletedAt: null,
    });
  });

  it('CA3: a lixeira na repetida de 3 deixa a carta faltante com 0, sem excluir a linha', async () => {
    const result = await service.remove({ userId: ANA, cardId: cardId(44) });

    expect(result.card).toEqual({ cardId: cardId(44), status: 'MISSING', quantity: 0 });
    expect(repository.markings.get('colecao-ana:carta-44')?.deletedAt).toBeNull();
  });

  it('CA4: as duas ações na carta nunca marcada respondem 422 QUANTITY_ALREADY_ZERO', async () => {
    const key = { userId: ANA, cardId: cardId(50) };

    await expect(service.decrement(key)).rejects.toMatchObject({ code: 'QUANTITY_ALREADY_ZERO' });
    await expect(service.remove(key)).rejects.toMatchObject({ code: 'QUANTITY_ALREADY_ZERO' });
    expect(repository.markings.has('colecao-ana:carta-50')).toBe(false);
  });

  it('CA5: a carta de álbum fora da coleção responde 404', async () => {
    await expect(
      service.remove({ userId: ANA, cardId: 'carta-de-outro-album' }),
    ).rejects.toMatchObject({ statusCode: 404, code: 'COLLECTION_CARD_NOT_FOUND' });
  });
});
