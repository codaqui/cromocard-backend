import { describe, expect, it } from 'vitest';

import { Prisma } from '@/generated/prisma/client';

import type { CardPricesReader } from './listings.contract';
import type {
  CategoryRoot,
  CategoryRootsReader,
  CategorySubtreeReader,
} from '@/domains/catalog/category-roots.service';

import type {
  MostWantedRecord,
  PublicListingRecord,
  PublicListingsFilter,
  PublicListingsRepository,
} from './public-listings.repository';
import { MOST_WANTED_LIMIT, PublicListingsService } from './public-listings.service';
import { listPublicListingsQuerySchema } from './public-listings.validator';

const NOW = new Date('2026-11-30T12:00:00Z');
const POKEMON_ID = '0193a1b2-0000-7000-8000-000000000001';
const CONDITION_ID = '0193a1b2-0000-7000-8000-000000000002';
const POKEMON: CategoryRoot = { id: 'cat-pokemon', name: 'Pokémon' };

interface Fixture {
  recent?: PublicListingRecord[];
  total?: number;
  mostWanted?: MostWantedRecord[];
  roots?: Record<string, CategoryRoot>;
  prices?: Record<string, string>;
}

function setup({ recent = [], total, mostWanted = [], roots = {}, prices = {} }: Fixture = {}) {
  const calls = {
    since: null as Date | null,
    limit: 0,
    rootIds: [] as string[][],
    filters: [] as PublicListingsFilter[],
  };
  const repository: PublicListingsRepository = {
    findPage: (filter) => {
      calls.filters.push(filter);
      return Promise.resolve({
        items: recent.slice(0, filter.pageSize),
        total: total ?? recent.length,
      });
    },
    findMostWanted: (since, limit) => {
      calls.since = since;
      calls.limit = limit;
      return Promise.resolve(mostWanted.slice(0, limit));
    },
  };
  const categoryRoots: CategoryRootsReader & CategorySubtreeReader = {
    subtreeOf: (rootId) => Promise.resolve([rootId, `${rootId}-sub`]),
    rootsOf: (ids) => {
      calls.rootIds.push(ids);
      return Promise.resolve(new Map(ids.flatMap((id) => (roots[id] ? [[id, roots[id]]] : []))));
    },
  };
  const priceReader: CardPricesReader = {
    lowestPricesByCards: (ids) =>
      Promise.resolve(new Map(ids.flatMap((id) => (prices[id] ? [[id, prices[id]]] : [])))),
  };
  const deps = { repository, prices: priceReader, categoryRoots };
  return { service: new PublicListingsService(deps, () => NOW), calls };
}

function listing(id: string, overrides: Partial<PublicListingRecord['card']> = {}, photo?: string) {
  return {
    id,
    price: new Prisma.Decimal('380'),
    photos: photo ? [{ url: photo }] : [],
    card: {
      id: `card-${id}`,
      name: `Carta ${id}`,
      frontImageUrl: `https://img/${id}-frente.png`,
      categoryId: null,
      album: { id: 'album-1', title: 'Espada & Escudo', categoryId: 'cat-sub' },
      ...overrides,
    },
    condition: { id: 'cond-1', name: 'Near Mint' },
    seller: { id: 'seller-1', username: 'rodrigo_slabs' },
  } satisfies PublicListingRecord;
}

function sold(cardId: string, salesCount: number, categoryId: string | null = 'cat-sub') {
  return { cardId, name: `Carta ${cardId}`, frontImageUrl: null, categoryId, salesCount };
}

describe('PublicListingsService.list', () => {
  it('CA3: filtra pela categoria raiz e por todas as subcategorias', async () => {
    const { service, calls } = setup();

    await service.list(listPublicListingsQuerySchema.parse({ categoryId: POKEMON_ID }));

    expect(calls.filters[0]?.categoryIds).toEqual([POKEMON_ID, `${POKEMON_ID}-sub`]);
    expect(calls.filters[0]).not.toHaveProperty('categoryId');
  });

  it('CA1: sem categoria, não restringe a categoria', async () => {
    const { service, calls } = setup();

    await service.list(listPublicListingsQuerySchema.parse({}));

    expect(calls.filters[0]).not.toHaveProperty('categoryIds');
  });

  it('CA4, CA5, CA14, CA16: repassa busca, condição, faixa de preço e ordem', async () => {
    const { service, calls } = setup();
    const query = { q: 'chari', conditionId: CONDITION_ID, minPrice: '100', maxPrice: '2000' };

    await service.list(listPublicListingsQuerySchema.parse({ ...query, sort: 'price' }));

    expect(calls.filters[0]).toMatchObject({
      q: 'chari',
      conditionId: CONDITION_ID,
      minPrice: 100,
      maxPrice: 2000,
      sort: 'price',
    });
  });

  it('CA1: devolve os anúncios na ordem do repositório, com preço decimal e a página no meta', async () => {
    const { service } = setup({ recent: [listing('a'), listing('b')], total: 9 });

    const result = await service.list(listPublicListingsQuerySchema.parse({ pageSize: '2' }));

    expect(result.items.map(({ id }) => id)).toEqual(['a', 'b']);
    expect(result.items[0]?.price).toBe('380.00');
    expect(result.meta).toEqual({ page: 1, pageSize: 2, total: 9, totalPages: 5 });
  });

  it('L7: mostra a categoria raiz do álbum quando a carta não tem categoria própria', async () => {
    const { service } = setup({ recent: [listing('a')], roots: { 'cat-sub': POKEMON } });

    const { items } = await service.list(listPublicListingsQuerySchema.parse({}));

    expect(items[0]).toMatchObject({
      category: POKEMON,
      album: { title: 'Espada & Escudo' },
      seller: { username: 'rodrigo_slabs' },
      condition: { name: 'Near Mint' },
    });
  });

  it('L7: prefere a categoria da carta à do álbum', async () => {
    const { service, calls } = setup({ recent: [listing('a', { categoryId: 'cat-card' })] });

    await service.list(listPublicListingsQuerySchema.parse({}));

    expect(calls.rootIds).toEqual([['cat-card']]);
  });

  it('L8: usa a primeira foto do anúncio e, sem foto, a frente da carta', async () => {
    const { service } = setup({ recent: [listing('a', {}, 'https://img/foto.png'), listing('b')] });

    const { items } = await service.list(listPublicListingsQuerySchema.parse({}));

    expect(items.map(({ imageUrl }) => imageUrl)).toEqual([
      'https://img/foto.png',
      'https://img/b-frente.png',
    ]);
  });

  it('devolve categoria e álbum nulos para a carta avulsa sem categoria', async () => {
    const { service } = setup({ recent: [listing('a', { album: null })] });

    const { items } = await service.list(listPublicListingsQuerySchema.parse({}));

    expect(items[0]).toMatchObject({ category: null, album: null });
  });

  it('CA10: sem anúncios, devolve a lista vazia', async () => {
    const { service } = setup();

    const result = await service.list(listPublicListingsQuerySchema.parse({}));

    expect(result).toEqual({ items: [], meta: { page: 1, pageSize: 8, total: 0, totalPages: 0 } });
  });
});

describe('PublicListingsService.listMostWanted', () => {
  it('R5: consulta as vendas dos últimos 30 dias, limitadas a 4 cartas', async () => {
    const { service, calls } = setup();

    await service.listMostWanted();

    expect(calls.since).toEqual(new Date('2026-10-31T12:00:00Z'));
    expect(calls.limit).toBe(MOST_WANTED_LIMIT);
  });

  it('CA1: devolve as cartas na ordem de vendas, com a categoria raiz', async () => {
    const { service } = setup({
      mostWanted: [sold('c1', 18), sold('c2', 14)],
      roots: { 'cat-sub': POKEMON },
    });

    const result = await service.listMostWanted();

    expect(result.map(({ card, salesCount }) => [card.id, salesCount])).toEqual([
      ['c1', 18],
      ['c2', 14],
    ]);
    expect(result[0]?.category).toEqual(POKEMON);
  });

  it('CA15: "A partir de" é o menor preço ativo e fica nulo sem anúncio ativo', async () => {
    const { service } = setup({
      mostWanted: [sold('c1', 5), sold('c2', 3, null)],
      prices: { c1: '95.00' },
    });

    const result = await service.listMostWanted();

    expect(result.map(({ fromPrice, category }) => [fromPrice, category])).toEqual([
      ['95.00', null],
      [null, null],
    ]);
  });

  it('CA9: sem vendas no período, devolve a lista vazia', async () => {
    const { service } = setup();

    expect(await service.listMostWanted()).toEqual([]);
  });
});
