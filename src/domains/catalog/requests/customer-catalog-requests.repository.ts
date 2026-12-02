import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import { AlbumStatus, type CatalogRequestType } from '@/generated/prisma/enums';
import { type PaginationQuery, toSkipTake } from '@/shared/utils/pagination';
import { notDeleted } from '@/shared/utils/soft-delete';

const albumSelect = {
  id: true,
  title: true,
  publisher: true,
  categoryId: true,
} satisfies Prisma.AlbumSelect;

const myRequestSelect = {
  id: true,
  type: true,
  status: true,
  data: true,
  createdAt: true,
} satisfies Prisma.CatalogRequestSelect;

export type RequestAlbumRecord = Prisma.AlbumGetPayload<{ select: typeof albumSelect }>;
export type MyCatalogRequestRecord = Prisma.CatalogRequestGetPayload<{
  select: typeof myRequestSelect;
}>;

export type CheckedReference = 'categoryId' | 'rarityId' | 'languageId';
export type ReferencesToCheck = Record<CheckedReference, string>;

export interface NewCatalogRequest {
  requesterId: string;
  type: CatalogRequestType;
  data: Prisma.InputJsonObject;
}

export interface CustomerCatalogRequestsRepository {
  /** Álbuns que o cliente pode escolher: ativos e não excluídos, por título. */
  findActiveAlbums(): Promise<RequestAlbumRecord[]>;
  findActiveAlbum(id: string): Promise<RequestAlbumRecord | null>;
  /** Os campos cuja franquia, raridade ou idioma não existe (ou foi excluído). */
  findMissingReferences(references: ReferencesToCheck): Promise<CheckedReference[]>;
  create(request: NewCatalogRequest): Promise<MyCatalogRequestRecord>;
  findPageByRequester(
    requesterId: string,
    query: PaginationQuery,
  ): Promise<{ items: MyCatalogRequestRecord[]; total: number }>;
}

const activeAlbumWhere = {
  ...notDeleted,
  status: AlbumStatus.ACTIVE,
} satisfies Prisma.AlbumWhereInput;

export class PrismaCustomerCatalogRequestsRepository implements CustomerCatalogRequestsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  findActiveAlbums() {
    return this.prisma.album.findMany({
      where: activeAlbumWhere,
      select: albumSelect,
      orderBy: [{ title: 'asc' }, { id: 'asc' }],
    });
  }

  findActiveAlbum(id: string) {
    return this.prisma.album.findFirst({ where: { ...activeAlbumWhere, id }, select: albumSelect });
  }

  async findMissingReferences({ categoryId, rarityId, languageId }: ReferencesToCheck) {
    const [category, rarity, language] = await this.prisma.$transaction([
      this.prisma.category.count({ where: { id: categoryId, ...notDeleted } }),
      this.prisma.rarity.count({ where: { id: rarityId, ...notDeleted } }),
      this.prisma.language.count({ where: { id: languageId, ...notDeleted } }),
    ]);
    const found: Record<CheckedReference, number> = {
      categoryId: category,
      rarityId: rarity,
      languageId: language,
    };
    return (Object.keys(found) as CheckedReference[]).filter((field) => found[field] === 0);
  }

  create({ requesterId, type, data }: NewCatalogRequest) {
    return this.prisma.catalogRequest.create({
      data: { requesterId, type, data },
      select: myRequestSelect,
    });
  }

  async findPageByRequester(requesterId: string, query: PaginationQuery) {
    const where = { ...notDeleted, requesterId } satisfies Prisma.CatalogRequestWhereInput;
    const [items, total] = await this.prisma.$transaction([
      this.prisma.catalogRequest.findMany({
        where,
        select: myRequestSelect,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...toSkipTake(query),
      }),
      this.prisma.catalogRequest.count({ where }),
    ]);
    return { items, total };
  }
}
