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
  ReferencesToCheck,
  RequestAlbumRecord,
  RequestLanguage,
} from './customer-catalog-requests.repository';
import type {
  AlbumRequestData,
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

/** As opções dos formulários de carta (CCD023) e de álbum (CCD010). */
export interface RequestOptions {
  albums: RequestAlbumOption[];
  categories: CatalogReference[];
  rarities: CatalogReference[];
  languages: RequestLanguage[];
  publishers: string[];
}

type RequestData = CreateCatalogRequestInput['data'];

const REFERENCE_MESSAGES: Record<CheckedReference, string> = {
  categoryId: 'A franquia não está disponível no catálogo.',
  rarityId: 'A raridade não está disponível no catálogo.',
  languageId: 'O idioma não está disponível no catálogo.',
  languageCode: 'O idioma não está disponível no catálogo.',
};

const albumUnavailable = () =>
  new InvalidReferenceError([
    { field: 'data.albumId', message: 'O álbum não está disponível no catálogo.' },
  ]);

const categoryIdsOf = (albums: RequestAlbumRecord[]) =>
  albums.flatMap(({ categoryId }) => (categoryId ? [categoryId] : []));

const toReference = ({ id, name }: CatalogReference): CatalogReference => ({ id, name });

/** Tira as chaves sem valor, para o `data` guardar só o que o cliente informou. */
const withoutUndefined = (data: RequestData): Prisma.InputJsonObject =>
  Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined));

export class CustomerCatalogRequestsService {
  constructor(private readonly deps: CustomerCatalogRequestsDeps) {}

  async options(): Promise<RequestOptions> {
    const [albums, categories, rarities, languages, publishers] = await Promise.all([
      this.deps.repository.findActiveAlbums(),
      this.deps.defaultCategories.listDefaultsUncounted(),
      this.deps.references.listRarities(),
      this.deps.repository.findLanguages(),
      this.deps.repository.findPublishers(),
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
      publishers,
    };
  }

  /** Grava a sugestão `PENDING` com o cliente como solicitante, pronta para a fila da CCD064. */
  async create(requesterId: string, input: CreateCatalogRequestInput): Promise<MyCatalogRequest> {
    const data = await this.checkedData(input);
    const record = await this.deps.repository.create({
      requesterId,
      type: input.type,
      data: withoutUndefined(data),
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

  private checkedData(input: CreateCatalogRequestInput): Promise<RequestData> {
    return input.type === 'CARD' ? this.checkedCard(input.data) : this.checkedAlbum(input.data);
  }

  /** A carta com álbum tem a franquia do álbum (ADR-064, item 2), a mesma que a aprovação exige. */
  private async checkedCard(data: CardRequestData): Promise<CardRequestData> {
    const album = data.albumId ? await this.activeAlbum(data.albumId) : null;
    const categoryId = album?.categoryId ?? data.categoryId;
    if (!categoryId) throw new FranchiseRequiredError();

    await this.ensureReferences({
      categoryId,
      rarityId: data.rarityId,
      languageId: data.languageId,
    });
    return { ...data, categoryId };
  }

  /** O álbum precisa de uma franquia cadastrada; o idioma, quando vier, também (CCD010, R5). */
  private async checkedAlbum(data: AlbumRequestData): Promise<AlbumRequestData> {
    await this.ensureReferences({ categoryId: data.categoryId, languageCode: data.languageCode });
    return data;
  }

  private async ensureReferences(references: ReferencesToCheck): Promise<void> {
    const missing = await this.deps.repository.findMissingReferences(references);
    if (missing.length === 0) return;
    throw new InvalidReferenceError(
      missing.map((field) => ({ field: `data.${field}`, message: REFERENCE_MESSAGES[field] })),
    );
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
