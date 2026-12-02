import { describe, expect, it } from 'vitest';

import type { CollectionCardStatus } from '@/generated/prisma/enums';

import { CollectionAlbumNotFoundError, SharedAlbumNotFoundError } from './collection.errors';
import type {
  AlbumCardCounts,
  AlbumCardRow,
  AlbumCardsPageQuery,
  AlbumScope,
} from './collection-album-detail.repository';
import type { HighlightCandidate } from './collection-album-prices';
import type {
  AlbumShareRecord,
  CollectionAlbumShareRepository,
} from './collection-album-share.repository';
import {
  CollectionAlbumShareService,
  type CollectionAlbumShareServiceDeps,
} from './collection-album-share.service';
import type { CardPricesInCents } from './collection-prices';

const NOW = new Date('2026-12-01T15:00:00Z');
const UPDATED = new Date('2026-12-01T14:32:00Z');
const SAVED = new Date('2026-12-01T15:00:05Z');
const ELISA = 'user-elisa';

const COPA: AlbumShareRecord = {
  collectionId: 'colecao-elisa',
  albumId: 'copa',
  title: 'Copa do Mundo 2026',
  coverUrl: 'https://cdn/copa.png',
  totalCards: 54,
  username: 'elisa.raras',
  collectionPublic: true,
  showMissingOnShare: true,
  updatedAt: UPDATED,
};

const COUNTS_44_OF_54: AlbumCardCounts = {
  all: 54,
  owned: 44,
  missing: 10,
  duplicateCards: 5,
  extraCopies: 6,
};

const summary = (cardId: string, number: string): HighlightCandidate => ({
  cardId,
  name: `Carta ${cardId}`,
  number,
  frontImageUrl: `https://cdn/${cardId}.png`,
});

const OWNED_CARDS = [
  summary('courtois', '01'),
  summary('vinicius', '07'),
  summary('messi', '10'),
  summary('alisson', '02'),
];

const COPA_PRICES: CardPricesInCents = new Map([
  ['courtois', 38000],
  ['vinicius', 189000],
  ['messi', 425000],
  ['alisson', 20000],
]);

const missingRow = (cardId: string, number: string): AlbumCardRow => ({
  ...summary(cardId, number),
  description: null,
  variant: null,
  status: 'MISSING',
  quantity: 0,
  averageCents: null,
});

const MISSING_ROWS = [missingRow('mbappe', '09'), missingRow('kane', '11')];

interface PageCall {
  scope: AlbumScope;
  status?: CollectionCardStatus;
  page: AlbumCardsPageQuery;
}

interface Setup {
  own?: AlbumShareRecord | null;
  shared?: AlbumShareRecord | null;
  counts?: AlbumCardCounts;
  owned?: string[];
  prices?: CardPricesInCents;
}

function setup({
  own = COPA,
  shared = COPA,
  counts = COUNTS_44_OF_54,
  owned = OWNED_CARDS.map(({ cardId }) => cardId),
  prices = COPA_PRICES,
}: Setup = {}) {
  const saved: { scope: AlbumScope; value: boolean }[] = [];
  const pages: PageCall[] = [];
  const priced: string[][] = [];
  const asked: { userId?: string; username?: string; albumId: string }[] = [];
  const shares: CollectionAlbumShareRepository = {
    findOwnAlbum: (userId, albumId) => {
      asked.push({ userId, albumId });
      return Promise.resolve(own);
    },
    findSharedAlbum: (username, albumId) => {
      asked.push({ username, albumId });
      return Promise.resolve(shared);
    },
    saveShowMissing: (scope, value) => {
      saved.push({ scope, value });
      return Promise.resolve(SAVED);
    },
    findCardSummaries: (cardIds) =>
      Promise.resolve(OWNED_CARDS.filter(({ cardId }) => cardIds.includes(cardId))),
  };
  const deps: CollectionAlbumShareServiceDeps = {
    shares,
    albums: {
      countByStatus: () => Promise.resolve(counts),
      findOwnedCardIds: () => Promise.resolve(owned),
      findCardsPage: (scope, { status }, page) => {
        pages.push({ scope, status, page });
        return Promise.resolve({ rows: MISSING_ROWS, total: MISSING_ROWS.length });
      },
    },
    prices: {
      averagePrices: (cardIds) => {
        priced.push(cardIds);
        return Promise.resolve(new Map([...prices].filter(([id]) => cardIds.includes(id))));
      },
    },
    now: () => NOW,
  };
  return { service: new CollectionAlbumShareService(deps), saved, pages, priced, asked };
}

describe('CollectionAlbumShareService.getShare', () => {
  it('CA1: monta o cartão de 44 de 54 com o nome de usuário, as repetidas, o valor e a opção', async () => {
    const { service, asked } = setup();

    const share = await service.getShare(ELISA, 'copa');

    expect(asked).toEqual([{ userId: ELISA, albumId: 'copa' }]);
    expect(share).toMatchObject({
      albumId: 'copa',
      title: 'Copa do Mundo 2026',
      coverUrl: 'https://cdn/copa.png',
      totalCards: 54,
      username: 'elisa.raras',
      counts: COUNTS_44_OF_54,
      estimatedValue: '6720.00',
      updatedAt: UPDATED,
      collectionPublic: true,
      showMissingOnShare: true,
    });
    expect(share).not.toHaveProperty('collectionId');
  });

  it('CA15: os destaques são as três possuídas de maior média, da maior para a menor', async () => {
    const { service } = setup();

    const { highlights } = await service.getShare(ELISA, 'copa');

    expect(highlights).toEqual([
      { ...summary('messi', '10'), averagePrice: '4250.00' },
      { ...summary('vinicius', '07'), averagePrice: '1890.00' },
      { ...summary('courtois', '01'), averagePrice: '380.00' },
    ]);
  });

  it('R14: sem carta possuída, o valor é zero, não há destaques e os preços nem são consultados', async () => {
    const counts = { all: 54, owned: 0, missing: 54, duplicateCards: 0, extraCopies: 0 };
    const { service, priced } = setup({ counts, owned: [] });

    const share = await service.getShare(ELISA, 'copa');

    expect(share).toMatchObject({ counts, estimatedValue: '0.00', highlights: [] });
    expect(priced).toEqual([]);
  });

  it('R16: devolve a coleção privada e o dono sem nome de usuário para o modal avisar', async () => {
    const own = { ...COPA, collectionPublic: false, username: null };
    const { service } = setup({ own });

    const share = await service.getShare(ELISA, 'copa');

    expect(share).toMatchObject({ collectionPublic: false, username: null });
  });

  it('L13: o álbum sem total chega com o total zero, para o cartão mostrar o progresso indisponível', async () => {
    const counts = { all: 0, owned: 0, missing: 0, duplicateCards: 0, extraCopies: 0 };
    const { service } = setup({ own: { ...COPA, totalCards: 0 }, counts, owned: [] });

    const share = await service.getShare(ELISA, 'copa');

    expect(share).toMatchObject({ totalCards: 0, counts });
  });

  it('CA9: álbum fora da coleção do cliente responde 404 COLLECTION_ALBUM_NOT_FOUND', async () => {
    const { service } = setup({ own: null });

    await expect(service.getShare(ELISA, 'outro')).rejects.toBeInstanceOf(
      CollectionAlbumNotFoundError,
    );
  });
});

describe('CollectionAlbumShareService.updateShare', () => {
  it('CA7: grava a opção desligada e devolve o cartão com ela e o novo "Atualizado"', async () => {
    const { service, saved } = setup();

    const share = await service.updateShare(ELISA, 'copa', { showMissingOnShare: false });

    expect(saved).toEqual([
      { scope: { collectionId: 'colecao-elisa', albumId: 'copa' }, value: false },
    ]);
    expect(share).toMatchObject({
      showMissingOnShare: false,
      updatedAt: SAVED,
      counts: COUNTS_44_OF_54,
    });
  });

  it('CA9: álbum fora da coleção responde 404 e não grava nada', async () => {
    const { service, saved } = setup({ own: null });

    await expect(
      service.updateShare(ELISA, 'outro', { showMissingOnShare: false }),
    ).rejects.toBeInstanceOf(CollectionAlbumNotFoundError);
    expect(saved).toEqual([]);
  });
});

describe('CollectionAlbumShareService.getSharedAlbum', () => {
  it('CA6: com a opção ligada, a página do link traz o cartão e todas as faltantes', async () => {
    const { service, pages, asked } = setup();

    const shared = await service.getSharedAlbum('elisa.raras', 'copa');

    expect(asked).toEqual([{ username: 'elisa.raras', albumId: 'copa' }]);
    expect(shared).toMatchObject({ title: 'Copa do Mundo 2026', counts: COUNTS_44_OF_54 });
    expect(shared.missingCards).toEqual([summary('mbappe', '09'), summary('kane', '11')]);
    expect(pages).toEqual([
      {
        scope: { collectionId: 'colecao-elisa', albumId: 'copa' },
        status: 'MISSING',
        page: expect.objectContaining({ skip: 0, take: 10 }) as AlbumCardsPageQuery,
      },
    ]);
  });

  it('CA14: com a opção desligada, só o progresso, sem consultar as faltantes', async () => {
    const { service, pages } = setup({ shared: { ...COPA, showMissingOnShare: false } });

    const shared = await service.getSharedAlbum('elisa.raras', 'copa');

    expect(shared.missingCards).toBeNull();
    expect(pages).toEqual([]);
  });

  it('CA6: a página do link não expõe a privacidade nem a opção do dono', async () => {
    const { service } = setup();

    const shared = await service.getSharedAlbum('elisa.raras', 'copa');

    expect(shared).not.toHaveProperty('collectionId');
    expect(shared).not.toHaveProperty('collectionPublic');
    expect(shared).not.toHaveProperty('showMissingOnShare');
  });

  it('CA13: com a coleção privada, responde 404 SHARED_ALBUM_NOT_FOUND', async () => {
    const { service } = setup({ shared: { ...COPA, collectionPublic: false } });

    await expect(service.getSharedAlbum('elisa.raras', 'copa')).rejects.toBeInstanceOf(
      SharedAlbumNotFoundError,
    );
  });

  it('L12: usuário inexistente, fora do ar ou álbum fora da coleção dele responde 404', async () => {
    const { service } = setup({ shared: null });

    await expect(service.getSharedAlbum('ninguem', 'copa')).rejects.toBeInstanceOf(
      SharedAlbumNotFoundError,
    );
  });
});
