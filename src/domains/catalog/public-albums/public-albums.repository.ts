import { visibleCardWhere } from '@/domains/catalog/card-options/visible-card';
import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import { AlbumStatus } from '@/generated/prisma/enums';
import { type PaginationQuery, toSkipTake } from '@/shared/utils/pagination';
import { notDeleted } from '@/shared/utils/soft-delete';

const albumResultSelect = {
  id: true,
  title: true,
  categoryId: true,
  _count: { select: { cards: { where: visibleCardWhere } } },
} satisfies Prisma.AlbumSelect;

export type AlbumSearchRecord = Prisma.AlbumGetPayload<{ select: typeof albumResultSelect }>;

export interface AlbumSearchCriteria extends PaginationQuery {
  q: string;
}

export interface PublicAlbumsRepository {
  findPage(criteria: AlbumSearchCriteria): Promise<{ items: AlbumSearchRecord[]; total: number }>;
}

export const publicAlbumWhere = {
  ...notDeleted,
  status: AlbumStatus.ACTIVE,
} satisfies Prisma.AlbumWhereInput;

const searchableAlbumWhere = (q: string): Prisma.AlbumWhereInput => ({
  ...publicAlbumWhere,
  title: { contains: q, mode: 'insensitive' },
});

export class PrismaPublicAlbumsRepository implements PublicAlbumsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findPage(criteria: AlbumSearchCriteria) {
    const where = searchableAlbumWhere(criteria.q);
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
}
