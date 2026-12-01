import { activeCardWhere } from '@/domains/catalog/card-options/active-card';
import { visibleCardWhere } from '@/domains/catalog/card-options/visible-card';
import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import { AlbumStatus, PriceSource } from '@/generated/prisma/enums';
import { notDeleted } from '@/shared/utils/soft-delete';

const named = { select: { id: true, name: true } } as const;

const publicCardSelect = {
  id: true,
  name: true,
  number: true,
  frontImageUrl: true,
  backImageUrl: true,
  album: { select: { id: true, title: true } },
  category: { select: { id: true, name: true, parentCategory: named } },
  rarity: named,
  language: named,
  photos: { where: notDeleted, orderBy: { sortOrder: 'asc' }, select: { url: true } },
} satisfies Prisma.CardSelect;

export type PublicCardRecord = Prisma.CardGetPayload<{ select: typeof publicCardSelect }>;

const searchResultSelect = {
  id: true,
  name: true,
  number: true,
  variants: true,
  frontImageUrl: true,
  album: { select: { id: true, title: true } },
} satisfies Prisma.CardSelect;

export type CardSearchRecord = Prisma.CardGetPayload<{ select: typeof searchResultSelect }>;

export interface CardSearchCriteria {
  q: string;
  albumId?: string;
  limit: number;
}

export interface CardsRepository {
  findPublicById(id: string): Promise<PublicCardRecord | null>;
  existsPublic(id: string): Promise<boolean>;
  averageSalePriceSince(cardId: string, since: Date): Promise<Prisma.Decimal | null>;
  searchActive(criteria: CardSearchCriteria): Promise<CardSearchRecord[]>;
}

const publicWhere = (id: string): Prisma.CardWhereInput => ({ id, ...visibleCardWhere });

const searchableWhere = (q: string): Prisma.CardWhereInput => ({
  ...activeCardWhere,
  AND: [
    ...activeCardWhere.AND,
    { OR: [{ albumId: null }, { album: { status: AlbumStatus.ACTIVE } }] },
    {
      OR: [
        { name: { contains: q, mode: 'insensitive' } },
        { number: { contains: q, mode: 'insensitive' } },
      ],
    },
  ],
});

const outsideAlbum = (albumId?: string): Prisma.CardWhereInput =>
  albumId ? { OR: [{ albumId: null }, { albumId: { not: albumId } }] } : {};

const searchOrder = [
  { name: 'asc' },
  { id: 'asc' },
] satisfies Prisma.CardOrderByWithRelationInput[];

export class PrismaCardsRepository implements CardsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  findPublicById(id: string): Promise<PublicCardRecord | null> {
    return this.prisma.card.findFirst({ where: publicWhere(id), select: publicCardSelect });
  }

  async existsPublic(id: string): Promise<boolean> {
    return (await this.prisma.card.count({ where: publicWhere(id) })) > 0;
  }

  async averageSalePriceSince(cardId: string, since: Date): Promise<Prisma.Decimal | null> {
    const result = await this.prisma.priceHistory.aggregate({
      where: { cardId, source: PriceSource.SALE, referenceDate: { gte: since }, ...notDeleted },
      _avg: { price: true },
    });
    return result._avg.price;
  }

  async searchActive({ q, albumId, limit }: CardSearchCriteria): Promise<CardSearchRecord[]> {
    const fromAlbum = albumId
      ? await this.findMatches({ ...searchableWhere(q), albumId }, limit)
      : [];
    const others = await this.findMatches(
      { ...searchableWhere(q), ...outsideAlbum(albumId) },
      limit - fromAlbum.length,
    );
    return [...fromAlbum, ...others];
  }

  private findMatches(where: Prisma.CardWhereInput, take: number): Promise<CardSearchRecord[]> {
    if (take <= 0) return Promise.resolve([]);
    return this.prisma.card.findMany({
      where,
      select: searchResultSelect,
      orderBy: searchOrder,
      take,
    });
  }
}
