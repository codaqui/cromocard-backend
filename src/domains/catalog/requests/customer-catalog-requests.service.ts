import type { CategoryRoot, CategoryRootsReader } from '@/domains/catalog/category-roots.service';
import type { Prisma } from '@/generated/prisma/client';
import { buildPaginationMeta, type Paginated } from '@/shared/utils/pagination';

import type { ReferenceIds, ReferenceNames } from './catalog-requests.repository';
import { referenceIdsOf } from './catalog-requests.view';
import { FranchiseRequiredError, InvalidReferenceError } from './customer-catalog-requests.errors';
import type {
  CheckedReference,
  CustomerCatalogRequestsRepository,
  MyCatalogRequestRecord,
  RequestAlbumRecord,
} from './customer-catalog-requests.repository';
import type {
  CardRequestData,
  CreateCatalogRequestInput,
  ListMyCatalogRequestsQuery,
} from './customer-catalog-requests.validator';
import { type MyCatalogRequest, toMyRequest } from './customer-catalog-requests.view';

export interface CatalogReference {
  id: string;
  name: string;
}

export interface RequestReferencesReader {
  listRarities(): Promise<CatalogReference[]>;
  listLanguages(): Promise<CatalogReference[]>;
}

export interface DefaultCategoriesReader {
  listDefaultsUncounted(): Promise<CatalogReference[]>;
}

export interface ReferenceNamesReader {
  findReferenceNames(ids: ReferenceIds): Promise<ReferenceNames>;
}

export interface CustomerCatalogRequestsDeps {
  repository: CustomerCatalogRequestsRepository;
  references: RequestReferencesReader;
  defaultCategories: DefaultCategoriesReader;
  categoryRoots: CategoryRootsReader;
  referenceNames: ReferenceNamesReader;
}

export interface RequestAlbumOption {
  id: string;
  title: string;
  publisher: string | null;
  franchise: CategoryRoot | null;
}

export interface CardRequestOptions {
  albums: RequestAlbumOption[];
  categories: CatalogReference[];
  rarities: CatalogReference[];
  languages: CatalogReference[];
}

const REFERENCE_MESSAGES: Record<CheckedReference, string> = {
  categoryId: 'A franquia não está disponível no catálogo.',
  rarityId: 'A raridade não está disponível no catálogo.',
  languageId: 'O idioma não está disponível no catálogo.',
};

const albumUnavailable = () =>
  new InvalidReferenceError([
    { field: 'data.albumId', message: 'O álbum não está disponível no catálogo.' },
  ]);

const categoryIdsOf = (albums: RequestAlbumRecord[]) =>
  albums.flatMap(({ categoryId }) => (categoryId ? [categoryId] : []));

const toReference = ({ id, name }: CatalogReference): CatalogReference => ({ id, name });

/** Tira as chaves sem valor, para o `data` guardar só o que o cliente informou. */
const withoutUndefined = (data: CardRequestData): Prisma.InputJsonObject =>
  Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined));

export class CustomerCatalogRequestsService {
  constructor(private readonly deps: CustomerCatalogRequestsDeps) {}

  async options(): Promise<CardRequestOptions> {
    const [albums, categories, rarities, languages] = await Promise.all([
      this.deps.repository.findActiveAlbums(),
      this.deps.defaultCategories.listDefaultsUncounted(),
      this.deps.references.listRarities(),
      this.deps.references.listLanguages(),
    ]);
    const roots = await this.deps.categoryRoots.rootsOf(categoryIdsOf(albums));
    const franchiseOf = (categoryId: string | null) =>
      (categoryId && roots.get(categoryId)) || null;
    return {
      albums: albums.map(({ id, title, publisher, categoryId }) => ({
        id,
        title,
        publisher,
        franchise: franchiseOf(categoryId),
      })),
      categories: categories.map(toReference),
      rarities,
      languages,
    };
  }

  /** Grava a sugestão `PENDING` com o cliente como solicitante (R7), pronta para a fila da CCD064. */
  async create(
    requesterId: string,
    { type, data }: CreateCatalogRequestInput,
  ): Promise<MyCatalogRequest> {
    const card = await this.checkedCard(data);
    const record = await this.deps.repository.create({
      requesterId,
      type,
      data: withoutUndefined(card),
    });
    return toMyRequest(record, await this.namesOf([record]));
  }

  async listMine(
    requesterId: string,
    query: ListMyCatalogRequestsQuery,
  ): Promise<Paginated<MyCatalogRequest>> {
    const { items, total } = await this.deps.repository.findPageByRequester(requesterId, query);
    return { items: await this.withNames(items), meta: buildPaginationMeta(query, total) };
  }

  /** A carta com álbum tem a franquia do álbum (ADR-064, item 2), a mesma que a aprovação exige. */
  private async checkedCard(data: CardRequestData): Promise<CardRequestData> {
    const album = data.albumId ? await this.activeAlbum(data.albumId) : null;
    const categoryId = album?.categoryId ?? data.categoryId;
    if (!categoryId) throw new FranchiseRequiredError();

    const references = { categoryId, rarityId: data.rarityId, languageId: data.languageId };
    const missing = await this.deps.repository.findMissingReferences(references);
    if (missing.length > 0) {
      throw new InvalidReferenceError(
        missing.map((field) => ({ field: `data.${field}`, message: REFERENCE_MESSAGES[field] })),
      );
    }
    return { ...data, categoryId };
  }

  private async activeAlbum(id: string): Promise<RequestAlbumRecord> {
    const album = await this.deps.repository.findActiveAlbum(id);
    if (!album) throw albumUnavailable();
    return album;
  }

  private namesOf(records: MyCatalogRequestRecord[]): Promise<ReferenceNames> {
    return this.deps.referenceNames.findReferenceNames(referenceIdsOf(records));
  }

  private async withNames(records: MyCatalogRequestRecord[]): Promise<MyCatalogRequest[]> {
    const names = await this.namesOf(records);
    return records.map((record) => toMyRequest(record, names));
  }
}
