import { visibleCardWhere } from '@/domains/catalog/card-options/visible-card';
import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import { AlbumStatus } from '@/generated/prisma/enums';
import { type PaginationQuery, toSkipTake } from '@/shared/utils/pagination';
import { notDeleted } from '@/shared/utils/soft-delete';

import type { ListAlbumCardsQuery } from './public-albums.validator';

const publishedCards = { cards: { where: visibleCardWhere } } as const;

const albumResultSelect = {
  id: true,
  title: true,
  categoryId: true,
  _count: { select: publishedCards },
} satisfies Prisma.AlbumSelect;

const albumDetailSelect = {
  ...albumResultSelect,
  description: true,
  coverUrl: true,
  year: true,
} satisfies Prisma.AlbumSelect;

const albumCardSelect = {
  id: true,
  number: true,
  name: true,
  frontImageUrl: true,
} satisfies Prisma.CardSelect;

export type AlbumSearchRecord = Prisma.AlbumGetPayload<{ select: typeof albumResultSelect }>;
export type AlbumDetailRecord = Prisma.AlbumGetPayload<{ select: typeof albumDetailSelect }>;
export type AlbumCard = Prisma.CardGetPayload<{ select: typeof albumCardSelect }>;
export type AlbumOption = { id: string; title: string };

export interface AlbumSearchCriteria extends PaginationQuery {
  q: string;
}

interface Page<T> {
  items: T[];
  total: number;
}

export interface PublicAlbumsRepository {
  findPage(criteria: AlbumSearchCriteria): Promise<Page<AlbumSearchRecord>>;
  findOptions(query: PaginationQuery): Promise<Page<AlbumOption>>;
  findById(id: string): Promise<AlbumDetailRecord | null>;
  findCards(albumId: string, query: ListAlbumCardsQuery): Promise<Page<AlbumCard>>;
}

export const publicAlbumWhere = {
  ...notDeleted,
  status: AlbumStatus.ACTIVE,
} satisfies Prisma.AlbumWhereInput;

const insensitive = (term: string) => ({ contains: term, mode: 'insensitive' as const });

const albumCardsWhere = (albumId: string, q?: string): Prisma.CardWhereInput => ({
  ...visibleCardWhere,
  albumId,
  ...(q ? { OR: [{ name: insensitive(q) }, { number: insensitive(q) }] } : {}),
});

export class PrismaPublicAlbumsRepository implements PublicAlbumsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findPage(criteria: AlbumSearchCriteria) {
    const where = { ...publicAlbumWhere, title: insensitive(criteria.q) };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.album.findMany({
        where,
        select: albumResultSelect,
        orderBy: [{ title: 'asc' }, { id: 'asc' }],
        ...toSkipTake(criteria),
      }),
      this.prisma.album.count({ where }),
    ]);
    return { items, total };
  }

  async findOptions(query: PaginationQuery) {
    const [items, total] = await this.prisma.$transaction([
      this.prisma.album.findMany({
        where: publicAlbumWhere,
        select: { id: true, title: true },
        orderBy: [{ title: 'asc' }, { id: 'asc' }],
        ...toSkipTake(query),
      }),
      this.prisma.album.count({ where: publicAlbumWhere }),
    ]);
    return { items, total };
  }

  findById(id: string) {
    return this.prisma.album.findFirst({
      where: { ...publicAlbumWhere, id },
      select: albumDetailSelect,
    });
  }

  async findCards(albumId: string, query: ListAlbumCardsQuery) {
    const where = albumCardsWhere(albumId, query.q);
    const [items, total] = await this.prisma.$transaction([
      this.prisma.card.findMany({
        where,
        select: albumCardSelect,
        orderBy: [{ number: 'asc' }, { name: 'asc' }, { id: 'asc' }],
        ...toSkipTake(query),
      }),
      this.prisma.card.count({ where }),
    ]);
    return { items, total };
  }
}
