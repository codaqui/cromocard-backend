import {
  visibleCardSql,
  visibleCardWhere,
} from '@/domains/catalog/card-options/card-options.module';
import { Prisma, type PrismaClient } from '@/generated/prisma/client';
import { AlbumStatus } from '@/generated/prisma/enums';
import { notDeleted } from '@/shared/utils/soft-delete';

import {
  availabilityOf,
  groupAvailability,
  type TargetAvailability,
} from './favorite-availability';
import {
  activeFavoritesWhere,
  albumsList,
  cardsList,
  groupsList,
  type FavoriteList,
} from './favorite-lists';
import { favoriteTargets, type FavoriteTargetKey } from './favorite-targets';
import type {
  FavoriteAlbumRecord,
  FavoriteCardRecord,
  FavoriteGroupItem,
  FavoriteRef,
  FavoritesSummary,
} from './favorites.types';

export interface FavoritesPageQuery {
  q?: string;
  skip: number;
  take: number;
}

export interface FavoritesPage<Item> {
  items: Item[];
  total: number;
}

export interface FavoriteCardsPages {
  findCardsPage(
    userId: string,
    query: FavoritesPageQuery,
  ): Promise<FavoritesPage<FavoriteCardRecord>>;
}

export interface FavoriteAlbumsPages {
  findAlbumsPage(
    userId: string,
    query: FavoritesPageQuery,
  ): Promise<FavoritesPage<FavoriteAlbumRecord>>;
}

export interface FavoriteGroupsPages {
  findGroupsPage(
    userId: string,
    query: FavoritesPageQuery,
  ): Promise<FavoritesPage<FavoriteGroupItem>>;
}

export interface FavoritesRepository {
  targetAvailability(userId: string, ref: FavoriteRef): Promise<TargetAvailability>;
  isFavorited(userId: string, ref: FavoriteRef): Promise<boolean>;
  add(userId: string, ref: FavoriteRef): Promise<void>;
  remove(userId: string, ref: FavoriteRef): Promise<void>;
  summary(userId: string): Promise<FavoritesSummary>;
}

function targetColumn(target: FavoriteTargetKey): Prisma.Sql {
  return Prisma.raw(`"${favoriteTargets[target].column}"`);
}

function activeFavorite(userId: string, { target, id }: FavoriteRef): Prisma.FavoriteWhereInput {
  return { userId, [favoriteTargets[target].field]: id, ...notDeleted };
}

async function availabilityByCount(count: Promise<number>): Promise<TargetAvailability> {
  return availabilityOf((await count) > 0);
}

export class PrismaFavoritesRepository
  implements FavoritesRepository, FavoriteCardsPages, FavoriteAlbumsPages, FavoriteGroupsPages
{
  constructor(private readonly prisma: PrismaClient) {}

  private readonly availability: Record<
    FavoriteTargetKey,
    (userId: string, id: string) => Promise<TargetAvailability>
  > = {
    cards: (_userId, id) =>
      availabilityByCount(this.prisma.card.count({ where: { id, ...visibleCardWhere } })),
    albums: (_userId, id) =>
      availabilityByCount(
        this.prisma.album.count({ where: { id, status: AlbumStatus.ACTIVE, ...notDeleted } }),
      ),
    groups: async (userId, id) => groupAvailability(await this.groupAccess(userId, id)),
  };

  targetAvailability(userId: string, { target, id }: FavoriteRef): Promise<TargetAvailability> {
    return this.availability[target](userId, id);
  }

  async isFavorited(userId: string, ref: FavoriteRef): Promise<boolean> {
    return (await this.prisma.favorite.count({ where: activeFavorite(userId, ref) })) > 0;
  }

  async add(userId: string, { target, id }: FavoriteRef): Promise<void> {
    const column = targetColumn(target);
    const type = favoriteTargets[target].type;
    await this.prisma.$executeRaw`
      INSERT INTO favorites (user_id, type, ${column})
      VALUES (${userId}::uuid, ${type}::favorite_type, ${id}::uuid)
      ON CONFLICT (user_id, ${column}) WHERE deleted_at IS NULL DO NOTHING`;
  }

  async remove(userId: string, ref: FavoriteRef): Promise<void> {
    await this.prisma.favorite.updateMany({
      where: activeFavorite(userId, ref),
      data: { deletedAt: new Date() },
    });
  }

  findCardsPage(userId: string, query: FavoritesPageQuery) {
    return this.findPage(userId, cardsList, query);
  }

  findAlbumsPage(userId: string, query: FavoritesPageQuery) {
    return this.findPage(userId, albumsList, query);
  }

  findGroupsPage(userId: string, query: FavoritesPageQuery) {
    return this.findPage(userId, groupsList, query);
  }

  async summary(userId: string): Promise<FavoritesSummary> {
    const [counts] = await this.prisma.$queryRaw<[Omit<FavoritesSummary, 'total'>]>`
      SELECT count(*) FILTER (WHERE f.type = 'CARD' AND c.id IS NOT NULL)::int AS cards,
             count(*) FILTER (WHERE f.type = 'ALBUM' AND a.id IS NOT NULL)::int AS albums,
             count(*) FILTER (WHERE f.type = 'GROUP' AND gm.id IS NOT NULL)::int AS groups
        FROM favorites f
        LEFT JOIN cards c ON c.id = f.card_id AND ${visibleCardSql('c')}
        LEFT JOIN albums a ON a.id = f.album_id AND a.status = 'ACTIVE' AND a.deleted_at IS NULL
        LEFT JOIN groups g ON g.id = f.group_id AND g.deleted_at IS NULL
        LEFT JOIN group_members gm ON gm.group_id = g.id AND gm.user_id = f.user_id
                                  AND gm.deleted_at IS NULL
       WHERE f.user_id = ${userId}::uuid AND f.deleted_at IS NULL`;
    return { ...counts, total: counts.cards + counts.albums + counts.groups };
  }

  private async groupAccess(userId: string, id: string) {
    const group = await this.prisma.group.findFirst({
      where: { id, ...notDeleted },
      select: { status: true, members: { where: { userId, ...notDeleted }, select: { id: true } } },
    });
    return group && { status: group.status, isMember: group.members.length > 0 };
  }

  private async findPage<Row, Item>(
    userId: string,
    list: FavoriteList<Row, Item>,
    { q, skip, take }: FavoritesPageQuery,
  ): Promise<FavoritesPage<Item>> {
    const where = activeFavoritesWhere(userId, list, q);
    const [rows, [{ total }]] = await Promise.all([
      this.prisma.$queryRaw<Row[]>`${list.select} ${list.from} ${where}
        ORDER BY f.created_at DESC, f.id DESC LIMIT ${take} OFFSET ${skip}`,
      this.prisma.$queryRaw<
        [{ total: number }]
      >`SELECT count(*)::int AS total ${list.from} ${where}`,
    ]);
    return { items: rows.map(list.toRecord), total };
  }
}
