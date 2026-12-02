import { beforeEach, describe, expect, it } from 'vitest';

import type { CollectionCardStatus } from '@/generated/prisma/enums';
import type { Transaction } from '@/lib/transaction';

import type { AlbumCardCounts, AlbumScope } from './collection-album-detail.repository';
import type {
  AlbumOwnerKey,
  CollectionAlbumResetRepository,
} from './collection-album-reset.repository';
import { CollectionAlbumResetService } from './collection-album-reset.service';

const TX = {} as Transaction;
const ANA = 'ana';
const COLLECTION = 'colecao-ana';

interface Marking {
  collectionId: string;
  cardId: string;
  albumId: string;
  status: CollectionCardStatus;
  quantity: number;
  deleted: boolean;
}

/** Repository em memória: trava só o álbum ativo da coleção da Ana e exclui de verdade (logicamente) as marcações. */
class InMemoryAlbumReset implements CollectionAlbumResetRepository {
  markings: Marking[] = [];
  albumsInCollection = new Set(['copa', 'destinos', 'vazio']);
  progress = new Map<string, number>([
    ['copa', 81.48],
    ['destinos', 50],
  ]);
  locked: string[] = [];

  lockAlbum({ userId, albumId }: AlbumOwnerKey): Promise<AlbumScope | null> {
    const found = userId === ANA && this.albumsInCollection.has(albumId);
    if (found) this.locked.push(albumId);
    return Promise.resolve(found ? { collectionId: COLLECTION, albumId } : null);
  }

  countAlbumCards({ collectionId, albumId }: AlbumScope): Promise<AlbumCardCounts> {
    const active = this.activeOf(collectionId, albumId);
    const owned = active.filter(({ status }) => status !== 'MISSING');
    const duplicates = active.filter(({ status }) => status === 'DUPLICATE');
    return Promise.resolve({
      all: 54,
      owned: owned.length,
      missing: 54 - owned.length,
      duplicateCards: duplicates.length,
      extraCopies: duplicates.reduce((total, { quantity }) => total + quantity - 1, 0),
    });
  }

  softDeleteMarkings({ collectionId, albumId }: AlbumScope): Promise<number> {
    const active = this.activeOf(collectionId, albumId);
    active.forEach((marking) => (marking.deleted = true));
    return Promise.resolve(active.length);
  }

  resetProgress({ albumId }: AlbumScope): Promise<void> {
    this.progress.set(albumId, 0);
    return Promise.resolve();
  }

  mark(albumId: string, cardId: string, [status, quantity]: [CollectionCardStatus, number]) {
    this.markings.push({
      collectionId: COLLECTION,
      cardId,
      albumId,
      status,
      quantity,
      deleted: false,
    });
  }

  private activeOf(collectionId: string, albumId: string) {
    return this.markings.filter(
      (marking) =>
        marking.collectionId === collectionId && marking.albumId === albumId && !marking.deleted,
    );
  }
}

let repository: InMemoryAlbumReset;
let service: CollectionAlbumResetService;

beforeEach(() => {
  repository = new InMemoryAlbumReset();
  for (let number = 1; number <= 44; number += 1)
    repository.mark('copa', `copa-${String(number)}`, ['OWNED', 1]);
  repository.mark('copa', 'copa-45', ['DUPLICATE', 3]);
  repository.mark('copa', 'copa-46', ['MISSING', 0]);
  repository.mark('destinos', 'destinos-1', ['OWNED', 1]);
  repository.mark('vazio', 'vazio-1', ['MISSING', 0]);
  service = new CollectionAlbumResetService({
    albums: repository,
    runInTransaction: (work) => work(TX),
  });
});

describe('CollectionAlbumResetService.reset', () => {
  it('CA1: exclui logicamente todas as marcações do álbum, zera o progresso e devolve as contagens zeradas', async () => {
    const result = await service.reset({ userId: ANA, albumId: 'copa' });

    expect(result).toEqual({
      albumId: 'copa',
      resetCards: 46,
      counts: { all: 54, owned: 0, missing: 54, duplicateCards: 0, extraCopies: 0 },
    });
    expect(repository.markings.filter((m) => m.albumId === 'copa').every((m) => m.deleted)).toBe(
      true,
    );
    expect(repository.progress.get('copa')).toBe(0);
    expect(repository.locked).toEqual(['copa']);
  });

  it('CA2: as marcações e o progresso de outro álbum continuam iguais', async () => {
    await service.reset({ userId: ANA, albumId: 'copa' });

    expect(repository.markings.find((m) => m.cardId === 'destinos-1')).toMatchObject({
      deleted: false,
    });
    expect(repository.progress.get('destinos')).toBe(50);
  });

  it('CA8: álbum sem carta possuída (só a falta marcada) responde 422 e nada muda', async () => {
    await expect(service.reset({ userId: ANA, albumId: 'vazio' })).rejects.toMatchObject({
      statusCode: 422,
      code: 'ALBUM_HAS_NO_MARKINGS',
    });
    expect(repository.markings.find((m) => m.cardId === 'vazio-1')).toMatchObject({
      deleted: false,
    });
  });

  it.each([
    ['CA4: álbum fora da coleção do cliente', ANA, 'pokemon'],
    ['CA4: álbum da coleção de outro cliente', 'bruno', 'copa'],
  ])('%s responde 404 COLLECTION_ALBUM_NOT_FOUND', async (_name, userId, albumId) => {
    await expect(service.reset({ userId, albumId })).rejects.toMatchObject({
      statusCode: 404,
      code: 'COLLECTION_ALBUM_NOT_FOUND',
    });
    expect(repository.markings.some((m) => m.deleted)).toBe(false);
  });
});
