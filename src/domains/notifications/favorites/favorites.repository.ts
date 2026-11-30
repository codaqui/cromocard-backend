import { Prisma, type PrismaClient } from '@/generated/prisma/client';
import { CardStatus } from '@/generated/prisma/enums';
import { notDeleted } from '@/shared/utils/soft-delete';

import { favoriteTargets, type FavoriteTargetKey } from './favorite-targets';
import type { FavoriteCardRecord, FavoriteRef, FavoritesSummary } from './favorites.types';

export interface FavoriteCardsPageQuery {
  q?: string;
  skip: number;
  take: number;
}

export interface FavoriteCardsPage {
  items: FavoriteCardRecord[];
  total: number;
}

export interface FavoritesRepository {
  isTargetAvailable(ref: FavoriteRef): Promise<boolean>;
  isFavorited(userId: string, ref: FavoriteRef): Promise<boolean>;
  add(userId: string, ref: FavoriteRef): Promise<void>;
  remove(userId: string, ref: FavoriteRef): Promise<void>;
  findCardsPage(userId: string, query: FavoriteCardsPageQuery): Promise<FavoriteCardsPage>;
  summary(userId: string): Promise<FavoritesSummary>;
}

interface FavoriteCardRow {
  id: string;
  favoritedAt: Date;
  cardId: string;
  name: string;
  number: string | null;
  frontImageUrl: string | null;
  album: { id: string; title: string } | null;
}

const ACCENTED = 'áàâãäéèêëíìîïóòôõöúùûüç';
const PLAIN = 'aaaaaeeeeiiiiooooouuuuc';

function normalized(column: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`translate(lower(${column}), ${ACCENTED}, ${PLAIN})`;
}

function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

const cardsFrom = Prisma.sql`
      FROM favorites f
      JOIN cards c ON c.id = f.card_id AND c.status = 'ACTIVE' AND c.deleted_at IS NULL`;

function cardsFilter(userId: string, q?: string): Prisma.Sql {
  const byName = q
    ? Prisma.sql`AND ${normalized(Prisma.sql`c.name`)} LIKE ${normalized(Prisma.sql`${likePattern(q)}`)}`
    : Prisma.empty;
  return Prisma.sql`
     WHERE f.user_id = ${userId}::uuid AND f.type = 'CARD' AND f.deleted_at IS NULL ${byName}`;
}

const cardColumns = Prisma.sql`
    SELECT f.id::text, f.created_at AS "favoritedAt", c.id::text AS "cardId", c.name, c.number,
           c.front_image_url AS "frontImageUrl", CASE WHEN a.id IS NULL THEN NULL
                ELSE json_build_object('id', a.id::text, 'title', a.title) END AS album`;

const albumJoin = Prisma.sql`
      LEFT JOIN albums a ON a.id = c.album_id AND a.deleted_at IS NULL`;

function toRecord(row: FavoriteCardRow): FavoriteCardRecord {
  return {
    id: row.id,
    favoritedAt: row.favoritedAt.toISOString(),
    card: {
      id: row.cardId,
      name: row.name,
      number: row.number,
      frontImageUrl: row.frontImageUrl,
      album: row.album,
    },
  };
}

function targetColumn(target: FavoriteTargetKey): Prisma.Sql {
  return Prisma.raw(`"${favoriteTargets[target].column}"`);
}

function activeFavorite(userId: string, { target, id }: FavoriteRef): Prisma.FavoriteWhereInput {
  return { userId, [favoriteTargets[target].field]: id, ...notDeleted };
}

export class PrismaFavoritesRepository implements FavoritesRepository {
  constructor(private readonly prisma: PrismaClient) {}

  private readonly availability: Record<FavoriteTargetKey, (id: string) => Promise<number>> = {
    cards: (id) =>
      this.prisma.card.count({ where: { id, status: CardStatus.ACTIVE, ...notDeleted } }),
  };

  async isTargetAvailable({ target, id }: FavoriteRef): Promise<boolean> {
    return (await this.availability[target](id)) > 0;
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

  async findCardsPage(userId: string, { q, skip, take }: FavoriteCardsPageQuery) {
    const filter = cardsFilter(userId, q);
    const [rows, [{ total }]] = await Promise.all([
      this.prisma.$queryRaw<FavoriteCardRow[]>`${cardColumns} ${cardsFrom} ${albumJoin} ${filter}
        ORDER BY f.created_at DESC, f.id DESC LIMIT ${take} OFFSET ${skip}`,
      this.prisma.$queryRaw<
        [{ total: number }]
      >`SELECT count(*)::int AS total ${cardsFrom} ${filter}`,
    ]);
    return { items: rows.map(toRecord), total };
  }

  async summary(userId: string): Promise<FavoritesSummary> {
    const [counts] = await this.prisma.$queryRaw<[Omit<FavoritesSummary, 'total'>]>`
      SELECT count(*) FILTER (WHERE f.type = 'CARD' AND c.id IS NOT NULL)::int AS cards,
             count(*) FILTER (WHERE f.type = 'ALBUM')::int AS albums,
             count(*) FILTER (WHERE f.type = 'GROUP')::int AS groups
        FROM favorites f
        LEFT JOIN cards c ON c.id = f.card_id AND c.status = 'ACTIVE' AND c.deleted_at IS NULL
       WHERE f.user_id = ${userId}::uuid AND f.deleted_at IS NULL`;
    return { ...counts, total: counts.cards + counts.albums + counts.groups };
  }
}
