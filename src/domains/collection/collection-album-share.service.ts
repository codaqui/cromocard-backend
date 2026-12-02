import { CollectionAlbumNotFoundError, SharedAlbumNotFoundError } from './collection.errors';
import type {
  AlbumCardCounts,
  AlbumCardRow,
  AlbumScope,
  CollectionAlbumDetailRepository,
} from './collection-album-detail.repository';
import {
  type AlbumHighlight,
  averagePriceWindow,
  estimatedValueOf,
  type HighlightCandidate,
  ownedCardPrices,
  topHighlights,
} from './collection-album-prices';
import type {
  AlbumShareRecord,
  CollectionAlbumShareRepository,
} from './collection-album-share.repository';
import type { UpdateAlbumShareInput } from './collection-album-share.validator';
import type { CollectionPrices } from './collection-prices';

export interface CollectionAlbumShareServiceDeps {
  shares: CollectionAlbumShareRepository;
  albums: Pick<
    CollectionAlbumDetailRepository,
    'countByStatus' | 'findOwnedCardIds' | 'findCardsPage'
  >;
  prices: Pick<CollectionPrices, 'averagePrices'>;
  now: () => Date;
}

/** O cartão do modal, da imagem e da página pública: os mesmos números do cabeçalho do álbum (R3, R14, R15). */
export interface AlbumShareCard {
  albumId: string;
  title: string;
  coverUrl: string | null;
  totalCards: number;
  username: string | null;
  counts: AlbumCardCounts;
  estimatedValue: string;
  highlights: AlbumHighlight[];
  updatedAt: Date;
}

export interface AlbumShare extends AlbumShareCard {
  collectionPublic: boolean;
  showMissingOnShare: boolean;
}

export interface SharedAlbum extends AlbumShareCard {
  missingCards: HighlightCandidate[] | null;
}

const scopeOf = ({ collectionId, albumId }: AlbumShareRecord): AlbumScope => ({
  collectionId,
  albumId,
});

const toSummary = ({ cardId, name, number, frontImageUrl }: AlbumCardRow): HighlightCandidate => ({
  cardId,
  name,
  number,
  frontImageUrl,
});

export class CollectionAlbumShareService {
  constructor(private readonly deps: CollectionAlbumShareServiceDeps) {}

  async getShare(userId: string, albumId: string): Promise<AlbumShare> {
    return this.shareOf(await this.ownAlbum(userId, albumId));
  }

  /** A opção das faltantes grava ao mudar, sem botão de salvar (R8, CA7). */
  async updateShare(
    userId: string,
    albumId: string,
    { showMissingOnShare }: UpdateAlbumShareInput,
  ): Promise<AlbumShare> {
    const album = await this.ownAlbum(userId, albumId);
    const updatedAt = await this.deps.shares.saveShowMissing(scopeOf(album), showMissingOnShare);
    return this.shareOf({ ...album, showMissingOnShare, updatedAt });
  }

  /** A página do link, sem login: com a coleção privada ou o dono fora do ar, "não encontrado" (R16, L12). */
  async getSharedAlbum(username: string, albumId: string): Promise<SharedAlbum> {
    const album = await this.deps.shares.findSharedAlbum(username, albumId);
    if (!album?.collectionPublic) throw new SharedAlbumNotFoundError();
    const card = await this.cardOf(album);
    const { missing } = card.counts;
    const missingCards = album.showMissingOnShare
      ? await this.missingCardsOf(album, missing)
      : null;
    return { ...card, missingCards };
  }

  private async ownAlbum(userId: string, albumId: string): Promise<AlbumShareRecord> {
    const album = await this.deps.shares.findOwnAlbum(userId, albumId);
    if (!album) throw new CollectionAlbumNotFoundError();
    return album;
  }

  private async shareOf(album: AlbumShareRecord): Promise<AlbumShare> {
    const card = await this.cardOf(album);
    const { collectionPublic, showMissingOnShare } = album;
    return { ...card, collectionPublic, showMissingOnShare };
  }

  private async cardOf(album: AlbumShareRecord): Promise<AlbumShareCard> {
    const scope = scopeOf(album);
    const window = averagePriceWindow(this.deps.now());
    const [counts, prices] = await Promise.all([
      this.deps.albums.countByStatus(scope),
      ownedCardPrices(this.deps, scope, window),
    ]);
    const candidates = await this.deps.shares.findCardSummaries([...prices.keys()]);
    const { albumId, title, coverUrl, totalCards, username, updatedAt } = album;
    const highlights = topHighlights(candidates, prices);
    const estimatedValue = estimatedValueOf(prices);
    return {
      albumId,
      title,
      coverUrl,
      totalCards,
      username,
      counts,
      estimatedValue,
      highlights,
      updatedAt,
    };
  }

  /** As faltantes cadastradas do álbum, todas, pela ordem natural do número, como na aba Faltantes (R9). */
  private async missingCardsOf(
    album: AlbumShareRecord,
    missing: number,
  ): Promise<HighlightCandidate[]> {
    const priceWindow = averagePriceWindow(this.deps.now());
    const page = { skip: 0, take: missing, priceWindow };
    const { rows } = await this.deps.albums.findCardsPage(
      scopeOf(album),
      { status: 'MISSING' },
      page,
    );
    return rows.map(toSummary);
  }
}
