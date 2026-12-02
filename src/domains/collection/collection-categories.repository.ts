import { visibleCardSql } from '@/domains/catalog/card-options/card-options.module';
import { Prisma, type PrismaClient } from '@/generated/prisma/client';
import { notDeleted } from '@/shared/utils/soft-delete';

import { OWNED_STATUSES } from './collection.repository';

export interface AlbumCategoryOption {
  id: string;
  name: string;
  parentCategoryId: string | null;
  ownedCount: number;
}

export interface AlbumInCollection {
  collectionId: string;
  albumId: string;
}

export interface CollectionCategoriesRepository {
  isAlbumInCollection(target: AlbumInCollection): Promise<boolean>;
  listAlbumOptions(target: AlbumInCollection): Promise<AlbumCategoryOption[]>;
}

const ownedStatuses = Prisma.sql`${OWNED_STATUSES}::collection_card_status[]`;

const optionsCte = (albumId: string) => Prisma.sql`
    options AS (
      SELECT child.id, child.name, child.parent_category_id, child.display_order, child.is_pinned
        FROM categories child
        JOIN albums album ON album.id = ${albumId}::uuid
       WHERE child.parent_category_id = album.category_id AND child.deleted_at IS NULL
      UNION ALL
      SELECT child.id, child.name, child.parent_category_id, child.display_order, child.is_pinned
        FROM categories child
        JOIN options ON child.parent_category_id = options.id
       WHERE child.deleted_at IS NULL
    )`;

const descendantsCte = Prisma.sql`
    descendants AS (
      SELECT id AS option_id, id AS category_id FROM options
      UNION ALL
      SELECT descendants.option_id, child.id
        FROM categories child
        JOIN descendants ON child.parent_category_id = descendants.category_id
       WHERE child.deleted_at IS NULL
    )`;

function albumOptionsSql({ collectionId, albumId }: AlbumInCollection): Prisma.Sql {
  return Prisma.sql`
    WITH RECURSIVE ${optionsCte(albumId)}, ${descendantsCte}
    SELECT o.id::text AS id, o.name, o.parent_category_id::text AS "parentCategoryId",
           count(DISTINCT c.id) FILTER (WHERE m.status = ANY(${ownedStatuses}))::int AS "ownedCount"
      FROM options o
      JOIN descendants d ON d.option_id = o.id
      JOIN cards c ON c.album_id = ${albumId}::uuid AND c.category_id = d.category_id
      LEFT JOIN collection_cards m ON m.card_id = c.id
                                  AND m.collection_id = ${collectionId}::uuid
                                  AND m.deleted_at IS NULL
     WHERE ${visibleCardSql('c')}
     GROUP BY o.id, o.name, o.parent_category_id, o.display_order, o.is_pinned
     ORDER BY o.is_pinned DESC, o.display_order ASC NULLS LAST, o.name ASC`;
}

export class PrismaCollectionCategoriesRepository implements CollectionCategoriesRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async isAlbumInCollection({ collectionId, albumId }: AlbumInCollection): Promise<boolean> {
    const userAlbum = await this.prisma.userAlbum.findFirst({
      where: { collectionId, albumId, ...notDeleted, album: notDeleted },
      select: { id: true },
    });
    return userAlbum !== null;
  }

  listAlbumOptions(target: AlbumInCollection): Promise<AlbumCategoryOption[]> {
    return this.prisma.$queryRaw<AlbumCategoryOption[]>(albumOptionsSql(target));
  }
}
