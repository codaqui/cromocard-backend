import { Prisma } from '@/generated/prisma/client';
import { AlbumStatus } from '@/generated/prisma/enums';
import { notDeleted } from '@/shared/utils/soft-delete';

export const visibleAlbumWhere = {
  ...notDeleted,
  status: AlbumStatus.ACTIVE,
} satisfies Prisma.AlbumWhereInput;

export type AlbumAlias = 'a' | 'album';

export function visibleAlbumSql(alias: AlbumAlias): Prisma.Sql {
  const album = Prisma.raw(alias);
  return Prisma.sql`${album}.deleted_at IS NULL AND ${album}.status = ${visibleAlbumWhere.status}::album_status`;
}
