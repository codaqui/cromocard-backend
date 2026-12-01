import { describe, expect, it } from 'vitest';

import { Prisma } from '@/generated/prisma/client';
import { ListingStatus } from '@/generated/prisma/enums';

import type { SellerListingRecord, SellerListingsRepository } from './seller-listings.repository';
import { SellerListingsService } from './seller-listings.service';
import type { SellerListingsFilter } from './seller-listings.tabs';
import {
  listSellerListingsQuerySchema,
  type ListSellerListingsQuery,
} from './seller-listings.validator';

const SELLER_ID = '0190a000-0000-7000-8000-000000000001';
const OTHER_SELLER_ID = '0190a000-0000-7000-8000-0000000000ff';
const NOW = new Date('2026-11-29T12:00:00.000Z');
const DAY_IN_MS = 24 * 60 * 60 * 1000;

interface StoredListing extends SellerListingRecord {
  sellerId: string;
  deletedAt: Date | null;
}

interface ListingSeed {
  name: string;
  album?: string;
  price?: string;
  quantity?: number;
  status?: ListingStatus;
  daysAgo?: number;
  sellerId?: string;
  deleted?: boolean;
}

let sequence = 0;

function stored(seed: ListingSeed): StoredListing {
  sequence += 1;
  return {
    id: `0190a000-0000-7000-8000-${String(sequence).padStart(12, '0')}`,
    sellerId: seed.sellerId ?? SELLER_ID,
    status: seed.status ?? ListingStatus.ACTIVE,
    price: new Prisma.Decimal(seed.price ?? '100.00'),
    availableQuantity: seed.quantity ?? 1,
    createdAt: new Date(NOW.getTime() - (seed.daysAgo ?? 1) * DAY_IN_MS),
    deletedAt: seed.deleted ? NOW : null,
    card: {
      id: `card-${sequence}`,
      name: seed.name,
      frontImageUrl: null,
      album: seed.album ? { title: seed.album } : null,
    },
    condition: { id: 'condition-mint', name: 'Mint' },
  };
}

const STOCK_MATCH = {
  IN_STOCK: (quantity: number) => quantity > 0,
  OUT_OF_STOCK: (quantity: number) => quantity === 0,
  ANY: () => true,
};

const matchesSearch = (listing: StoredListing, q?: string) =>
  !q ||
  [listing.card.name, listing.card.album?.title ?? ''].some((text) =>
    text.toLowerCase().includes(q.toLowerCase()),
  );

const matchesFilter =
  (sellerId: string, { statuses, stock, createdSince }: SellerListingsFilter) =>
  (listing: StoredListing) =>
    listing.sellerId === sellerId &&
    listing.deletedAt === null &&
    statuses.includes(listing.status) &&
    STOCK_MATCH[stock](listing.availableQuantity) &&
    (!createdSince || listing.createdAt >= createdSince);

const SORTERS = {
  '-createdAt': (a: StoredListing, b: StoredListing) =>
    b.createdAt.getTime() - a.createdAt.getTime(),
  price: (a: StoredListing, b: StoredListing) => a.price.comparedTo(b.price),
  '-price': (a: StoredListing, b: StoredListing) => b.price.comparedTo(a.price),
};

function inMemoryRepository(listings: StoredListing[]): SellerListingsRepository {
  const select = (sellerId: string, filter: SellerListingsFilter) =>
    listings.filter(matchesFilter(sellerId, filter));
  return {
    lockActiveCard: () => Promise.resolve(true),
    lockActiveCondition: () => Promise.resolve(true),
    create: () => Promise.reject(new Error('não usado')),
    findPageBySeller: (sellerId, filter, { q, sort, page, pageSize }: ListSellerListingsQuery) => {
      const found = select(sellerId, filter)
        .filter((listing) => matchesSearch(listing, q))
        .sort(SORTERS[sort]);
      const items = found.slice((page - 1) * pageSize, page * pageSize);
      return Promise.resolve({ items, total: found.length });
    },
    countBySeller: (sellerId, filter) => Promise.resolve(select(sellerId, filter).length),
  };
}

function serviceWith(seeds: ListingSeed[]) {
  return new SellerListingsService({
    repository: inMemoryRepository(seeds.map(stored)),
    sellerAccounts: { isReady: () => Promise.resolve(true) },
    sellerAddresses: { hasPrimaryAddress: () => Promise.resolve(true) },
    isOwnListingPhoto: () => true,
    runInTransaction: (work) => work({} as never),
    now: () => NOW,
  });
}

const listOf = (seeds: ListingSeed[], query: Record<string, unknown> = {}) =>
  serviceWith(seeds).list(SELLER_ID, listSellerListingsQuerySchema.parse(query));

const namesOf = (page: { items: { card: { name: string } }[] }) =>
  page.items.map(({ card }) => card.name);

const mixedSeller: ListingSeed[] = [
  { name: 'Charizard', daysAgo: 3 },
  { name: 'Messi', daysAgo: 10 },
  { name: 'Pikachu', daysAgo: 20 },
  { name: 'Mewtwo', quantity: 0 },
  { name: 'Suicune', status: ListingStatus.PAUSED },
  { name: 'Excluído', deleted: true },
  { name: 'Encerrado', status: ListingStatus.CLOSED },
];

describe('SellerListingsService.list', () => {
  it('CA1: a aba Ativos traz só os ativos com estoque, sem esgotado, pausado ou excluído', async () => {
    const page = await listOf(mixedSeller, { status: 'ACTIVE' });

    expect(namesOf(page)).toEqual(['Charizard', 'Messi', 'Pikachu']);
    expect(page.items.every(({ soldOut }) => !soldOut)).toBe(true);
  });

  it('CA2: anúncios ativos de outro vendedor não aparecem nem contam', async () => {
    const page = await listOf([...mixedSeller, { name: 'Alheio', sellerId: OTHER_SELLER_ID }], {
      status: 'ACTIVE',
    });

    expect(namesOf(page)).not.toContain('Alheio');
    expect(page.meta.counts.active).toBe(3);
  });

  it('CA3: sem anúncios ativos, a lista vem vazia com total zero', async () => {
    const page = await listOf([{ name: 'Suicune', status: ListingStatus.PAUSED }], {
      status: 'ACTIVE',
    });

    expect(page.items).toEqual([]);
    expect(page.meta).toMatchObject({ total: 0, totalPages: 0 });
  });

  it('CA8: conta ativos, pausados, esgotados e os ativos criados nos últimos 7 dias', async () => {
    const page = await listOf([
      { name: 'Recente', daysAgo: 3 },
      { name: 'Antigo', daysAgo: 10 },
      { name: 'Suicune', status: ListingStatus.PAUSED },
      { name: 'Mewtwo', quantity: 0, daysAgo: 2 },
    ]);

    expect(page.meta.counts).toEqual({ active: 2, paused: 1, soldOut: 1, activeThisWeek: 1 });
    expect(page.meta.total).toBe(4);
  });

  it('CA8: a aba Esgotados traz os ativos sem estoque, marcados como esgotados', async () => {
    const page = await listOf(mixedSeller, { status: 'SOLD_OUT' });

    expect(namesOf(page)).toEqual(['Mewtwo']);
    expect(page.items[0]).toMatchObject({ status: 'ACTIVE', soldOut: true, availableQuantity: 0 });
  });

  it('a aba Pausados traz só os pausados, e Todos traz ativos, esgotados e pausados', async () => {
    const paused = await listOf(mixedSeller, { status: 'PAUSED' });
    const all = await listOf(mixedSeller);

    expect(namesOf(paused)).toEqual(['Suicune']);
    expect(namesOf(all)).toHaveLength(5);
    expect(namesOf(all)).not.toContain('Encerrado');
  });

  it('CA9: a busca acha pelo nome da carta ou pelo título do álbum, sem diferenciar maiúsculas', async () => {
    const seeds = [
      { name: 'Charizard VMAX', album: 'Destinos Brilhantes' },
      { name: 'Lionel Messi', album: 'Copa 2026' },
    ];

    expect(namesOf(await listOf(seeds, { status: 'ACTIVE', q: 'chari' }))).toEqual([
      'Charizard VMAX',
    ]);
    expect(namesOf(await listOf(seeds, { q: 'COPA' }))).toEqual(['Lionel Messi']);
  });

  it('CA10: ordena por mais recentes por padrão e por preço quando pedido', async () => {
    const seeds = [
      { name: 'Barata', price: '10.00', daysAgo: 5 },
      { name: 'Cara', price: '500.00', daysAgo: 1 },
      { name: 'Média', price: '80.00', daysAgo: 3 },
    ];

    expect(namesOf(await listOf(seeds))).toEqual(['Cara', 'Média', 'Barata']);
    expect(namesOf(await listOf(seeds, { sort: 'price' }))).toEqual(['Barata', 'Média', 'Cara']);
    expect(namesOf(await listOf(seeds, { sort: '-price' }))).toEqual(['Cara', 'Média', 'Barata']);
  });

  it('pagina de 20 em 20 e devolve o preço como texto com duas casas', async () => {
    const seeds = Array.from({ length: 25 }, (_, index) => ({
      name: `Carta ${index}`,
      price: '7.5',
    }));

    const second = await listOf(seeds, { page: 2 });

    expect(second.items).toHaveLength(5);
    expect(second.meta).toMatchObject({ page: 2, pageSize: 20, total: 25, totalPages: 2 });
    expect(second.items[0]?.price).toBe('7.50');
  });
});

describe('listSellerListingsQuerySchema', () => {
  it('aceita só as abas e ordenações do contrato', () => {
    expect(listSellerListingsQuerySchema.safeParse({ status: 'CLOSED' }).success).toBe(false);
    expect(listSellerListingsQuerySchema.safeParse({ sort: 'name' }).success).toBe(false);
    expect(listSellerListingsQuerySchema.parse({})).toMatchObject({ sort: '-createdAt', page: 1 });
  });

  it('ignora a busca vazia e recusa a busca com mais de 100 caracteres', () => {
    expect(listSellerListingsQuerySchema.parse({ q: '   ' }).q).toBeUndefined();
    expect(listSellerListingsQuerySchema.safeParse({ q: 'a'.repeat(101) }).success).toBe(false);
  });
});
