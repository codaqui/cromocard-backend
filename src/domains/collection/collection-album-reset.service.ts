import type { TransactionRunner } from '@/lib/transaction';

import { AlbumHasNoMarkingsError, CollectionAlbumNotFoundError } from './collection.errors';
import type { AlbumCardCounts } from './collection-album-detail.repository';
import type {
  AlbumOwnerKey,
  CollectionAlbumResetRepository,
} from './collection-album-reset.repository';

export interface CollectionAlbumResetServiceDeps {
  albums: CollectionAlbumResetRepository;
  runInTransaction: TransactionRunner;
}

export interface AlbumResetResult {
  albumId: string;
  resetCards: number;
  counts: AlbumCardCounts;
}

export class CollectionAlbumResetService {
  constructor(private readonly deps: CollectionAlbumResetServiceDeps) {}

  /**
   * Trava o álbum, recusa o reset sem carta possuída (L1), apaga logicamente as marcações das cartas do álbum e zera o
   * progresso, numa transação (R4–R6, R10). As contagens devolvidas são as das abas do detalhe, já zeradas.
   */
  reset(key: AlbumOwnerKey): Promise<AlbumResetResult> {
    const { albums, runInTransaction } = this.deps;
    return runInTransaction(async (tx) => {
      const scope = await albums.lockAlbum(key, tx);
      if (!scope) throw new CollectionAlbumNotFoundError();
      const { owned } = await albums.countAlbumCards(scope, tx);
      if (owned === 0) throw new AlbumHasNoMarkingsError();
      const resetCards = await albums.softDeleteMarkings(scope, tx);
      await albums.resetProgress(scope, tx);
      return {
        albumId: scope.albumId,
        resetCards,
        counts: await albums.countAlbumCards(scope, tx),
      };
    });
  }
}
