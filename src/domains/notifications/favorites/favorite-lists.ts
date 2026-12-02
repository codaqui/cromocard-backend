import { visibleCardSql } from '@/domains/catalog/card-options/card-options.module';
import { visibleAlbumSql } from '@/domains/catalog/public-albums/public-albums.module';
import { Prisma } from '@/generated/prisma/client';
import { FavoriteType } from '@/generated/prisma/enums';

import type { FavoriteAlbumRecord, FavoriteCardRecord, FavoriteGroupItem } from './favorites.types';

export interface FavoriteList<Row, Item> {
  type: FavoriteType;
  select: Prisma.Sql;
  from: Prisma.Sql;
  searchColumn: Prisma.Sql;
  toRecord: (row: Row) => Item;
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

interface FavoriteAlbumRow {
  id: string;
  favoritedAt: Date;
  albumId: string;
  title: string;
  publisher: string | null;
  totalCards: number;
  coverUrl: string | null;
}

interface FavoriteGroupRow {
  id: string;
  favoritedAt: Date;
  groupId: string;
  name: string;
  memberCount: number;
  muted: boolean;
}

const ACCENTED = 'áàâãäéèêëíìîïóòôõöúùûüç';
const PLAIN = 'aaaaaeeeeiiiiooooouuuuc';

function normalized(column: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`translate(lower(${column}), ${ACCENTED}, ${PLAIN})`;
}

function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

function searchBy(column: Prisma.Sql, q?: string): Prisma.Sql {
  if (!q) return Prisma.empty;
  return Prisma.sql`AND ${normalized(column)} LIKE ${normalized(Prisma.sql`${likePattern(q)}`)}`;
}

export function activeFavoritesWhere<Row, Item>(
  userId: string,
  list: FavoriteList<Row, Item>,
  q?: string,
): Prisma.Sql {
  return Prisma.sql`
     WHERE f.user_id = ${userId}::uuid AND f.type = ${list.type}::favorite_type
       AND f.deleted_at IS NULL ${searchBy(list.searchColumn, q)}`;
}

export const cardsList: FavoriteList<FavoriteCardRow, FavoriteCardRecord> = {
  type: FavoriteType.CARD,
  select: Prisma.sql`
    SELECT f.id::text, f.created_at AS "favoritedAt", c.id::text AS "cardId", c.name, c.number,
           c.front_image_url AS "frontImageUrl", CASE WHEN a.id IS NULL THEN NULL
                ELSE json_build_object('id', a.id::text, 'title', a.title) END AS album`,
  from: Prisma.sql`
      FROM favorites f
      JOIN cards c ON c.id = f.card_id AND ${visibleCardSql('c')}
      LEFT JOIN albums a ON a.id = c.album_id AND a.deleted_at IS NULL`,
  searchColumn: Prisma.sql`c.name`,
  toRecord: ({ id, favoritedAt, cardId, ...card }) => ({
    id,
    favoritedAt: favoritedAt.toISOString(),
    card: { id: cardId, ...card },
  }),
};

export const albumsList: FavoriteList<FavoriteAlbumRow, FavoriteAlbumRecord> = {
  type: FavoriteType.ALBUM,
  select: Prisma.sql`
    SELECT f.id::text, f.created_at AS "favoritedAt", a.id::text AS "albumId", a.title,
           a.publisher, a.total_cards AS "totalCards", a.cover_url AS "coverUrl"`,
  from: Prisma.sql`
      FROM favorites f
      JOIN albums a ON a.id = f.album_id AND ${visibleAlbumSql('a')}`,
  searchColumn: Prisma.sql`a.title`,
  toRecord: ({ id, favoritedAt, albumId, ...album }) => ({
    id,
    favoritedAt: favoritedAt.toISOString(),
    album: { id: albumId, ...album },
  }),
};

export const groupsList: FavoriteList<FavoriteGroupRow, FavoriteGroupItem> = {
  type: FavoriteType.GROUP,
  select: Prisma.sql`
    SELECT f.id::text, f.created_at AS "favoritedAt", g.id::text AS "groupId", g.name,
           (SELECT count(*)::int FROM group_members m
             WHERE m.group_id = g.id AND m.deleted_at IS NULL) AS "memberCount",
           coalesce(gm.muted_until > now(), false) AS muted`,
  from: Prisma.sql`
      FROM favorites f
      JOIN groups g ON g.id = f.group_id AND g.deleted_at IS NULL
      JOIN group_members gm ON gm.group_id = g.id AND gm.user_id = f.user_id
                           AND gm.deleted_at IS NULL`,
  searchColumn: Prisma.sql`g.name`,
  toRecord: ({ id, favoritedAt, groupId, name, memberCount, muted }) => ({
    id,
    favoritedAt: favoritedAt.toISOString(),
    group: { id: groupId, name, memberCount },
    muted,
  }),
};
