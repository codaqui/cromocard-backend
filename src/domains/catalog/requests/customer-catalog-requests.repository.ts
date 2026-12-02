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

export type CheckedReference = 'categoryId' | 'rarityId' | 'languageId' | 'languageCode';
/** Só as referências informadas são conferidas: o álbum não tem raridade, e o idioma dele é opcional. */
export type ReferencesToCheck = Partial<Record<CheckedReference, string | null>>;

export interface RequestLanguage {
  id: string;
  name: string;
  code: string;
}

export interface NewCatalogRequest {
  requesterId: string;
  type: CatalogRequestType;
  data: Prisma.InputJsonObject;
}

export interface CustomerCatalogRequestsRepository {
  /** Álbuns que o cliente pode escolher: ativos e não excluídos, por título. */
  findActiveAlbums(): Promise<RequestAlbumRecord[]>;
  findActiveAlbum(id: string): Promise<RequestAlbumRecord | null>;
  /** Editoras já usadas nos álbuns, para sugerir no formulário do álbum (CCD010, R10). */
  findPublishers(): Promise<string[]>;
  findLanguages(): Promise<RequestLanguage[]>;
  /** Os campos informados cuja franquia, raridade ou idioma não existe (ou foi excluído). */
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

  async findPublishers() {
    const albums = await this.prisma.album.findMany({
      where: { ...notDeleted, publisher: { not: null } },
      select: { publisher: true },
      distinct: ['publisher'],
      orderBy: { publisher: 'asc' },
    });
    return albums
      .map(({ publisher }) => publisher)
      .filter((publisher): publisher is string => publisher !== null);
  }

  findLanguages() {
    return this.prisma.language.findMany({
      where: notDeleted,
      select: { id: true, name: true, code: true },
      orderBy: { name: 'asc' },
    });
  }

  async findMissingReferences(references: ReferencesToCheck) {
    const informed = (
      Object.entries(references) as [CheckedReference, string | null | undefined][]
    ).filter((entry): entry is [CheckedReference, string] => Boolean(entry[1]));
    const counts = await this.prisma.$transaction(
      informed.map(([field, value]) => this.countOf(field, value)),
    );
    return informed.filter((_, index) => counts[index] === 0).map(([field]) => field);
  }

  private countOf(field: CheckedReference, value: string) {
    const counts: Record<CheckedReference, () => Prisma.PrismaPromise<number>> = {
      categoryId: () => this.prisma.category.count({ where: { id: value, ...notDeleted } }),
      rarityId: () => this.prisma.rarity.count({ where: { id: value, ...notDeleted } }),
      languageId: () => this.prisma.language.count({ where: { id: value, ...notDeleted } }),
      languageCode: () => this.prisma.language.count({ where: { code: value, ...notDeleted } }),
    };
    return counts[field]();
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
