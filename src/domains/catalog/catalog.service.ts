import type { AuditAction } from '@/domains/admin/audit-logs/audit-logs.validator';
import { CardStatus } from '@/generated/prisma/enums';
import type { Transaction, TransactionRunner } from '@/lib/transaction';
import type { AppError } from '@/shared/errors/app-error';
import { buildPaginationMeta, type Paginated } from '@/shared/utils/pagination';

import type { Album, AlbumsRepository } from './catalog-albums.repository';
import type { Card, CardDuplicate, CardsRepository } from './catalog-cards.repository';
import { ensurePublishable, type PublishableCard } from './card-publication';
import {
  AlbumHasCardsError,
  AlbumNotFoundError,
  CardAlreadyPublishedError,
  CardCategoryMismatchError,
  CardCodeTakenError,
  CardInUseError,
  CardNotFoundError,
  CardNumberOfDeletedCardError,
  CardNumberTakenError,
  CategoryInUseError,
  CategoryNotFoundError,
  CategoryParentInvalidError,
  LanguageNotFoundError,
  RarityNotFoundError,
  rejectDuplicateSlug,
  SlugTakenError,
  rejectDuplicateCard,
} from './catalog.errors';
import type {
  CardDuplicatesQuery,
  CreateAlbumInput,
  CreateCardInput,
  CreateCategoryInput,
  ListAlbumsQuery,
  ListCardsQuery,
  ListCategoriesQuery,
  UpdateAlbumInput,
  UpdateCardInput,
  UpdateCategoryInput,
} from './catalog.validator';
import { slugify } from '@/lib/slug';
import type { CategoriesRepository, Category } from './catalog-categories.repository';
import type { CategoryCardCounts } from './catalog-category-counts.repository';
import type { CatalogReference, ReferencesRepository } from './catalog-references.repository';
import type { CatalogSummary, CatalogSummaryRepository } from './catalog-summary.repository';
import type {
  CardCountsCache,
  CardUsage,
  CatalogAuditLog,
  DefaultBacksReader,
} from './catalog.ports';

export type CategoryWithCount = Category & { cardsCount: number };

export interface CatalogServiceDeps {
  albums: AlbumsRepository;
  cards: CardsRepository;
  categories: CategoriesRepository;
  cardCounts: CategoryCardCounts;
  cardCountsCache: CardCountsCache;
  references: ReferencesRepository;
  auditLog: CatalogAuditLog;
  summary: CatalogSummaryRepository;
  cardUsage: CardUsage;
  defaultBacks: DefaultBacksReader;
  runInTransaction: TransactionRunner;
}

interface AuditedChange {
  action: AuditAction;
  entityType: 'album' | 'card' | 'category';
  entityId: string;
}

interface CardReferences {
  albumId?: string | null;
  categoryId?: string | null;
  rarityId?: string | null;
  languageId?: string | null;
}

interface CardToPublish extends PublishableCard {
  backImageUrl?: string | null;
}

interface DraftPublication {
  id: string;
  changes: UpdateCardInput;
}

interface CardCategory {
  album: Album | null;
  categoryId?: string | null;
}

interface CardNumberSlot {
  albumId?: string | null;
  number?: string | null;
}

type ReferenceLookup = (id: string) => Promise<boolean>;

async function ensureReference(
  id: string | null | undefined,
  exists: ReferenceLookup,
  notFound: () => AppError,
): Promise<void> {
  if (id && !(await exists(id))) throw notFound();
}

function keepOrReplace<T>(replacement: T | undefined, current: T): T {
  return replacement === undefined ? current : replacement;
}

export class CatalogService {
  constructor(private readonly deps: CatalogServiceDeps) {}

  getSummary(): Promise<CatalogSummary> {
    return this.deps.summary.summarize();
  }

  async listAlbums(query: ListAlbumsQuery): Promise<Paginated<Album>> {
    const { items, total } = await this.deps.albums.findPage(query);
    return { items, meta: buildPaginationMeta(query, total) };
  }

  async findAlbum(id: string): Promise<Album> {
    const album = await this.deps.albums.findById(id);
    if (!album) throw new AlbumNotFoundError();
    return album;
  }

  async createAlbum(adminId: string, input: CreateAlbumInput): Promise<Album> {
    await this.ensureCategory(input.categoryId);
    const album = await this.deps.albums.create(input);
    await this.recordChange(adminId, {
      action: 'ALBUM_CREATED',
      entityType: 'album',
      entityId: album.id,
    });
    return album;
  }

  async updateAlbum(adminId: string, id: string, input: UpdateAlbumInput): Promise<Album> {
    await this.findAlbum(id);
    await this.ensureCategory(input.categoryId);
    const album = await this.deps.albums.update(id, input);
    await this.recordChange(adminId, {
      action: 'ALBUM_UPDATED',
      entityType: 'album',
      entityId: id,
    });
    return album;
  }

  async deleteAlbum(adminId: string, id: string): Promise<void> {
    await this.findAlbum(id);
    if ((await this.deps.cards.countByAlbum(id)) > 0) throw new AlbumHasCardsError();
    await this.deps.albums.softDelete(id);
    await this.recordChange(adminId, {
      action: 'ALBUM_DELETED',
      entityType: 'album',
      entityId: id,
    });
  }

  async listCards(query: ListCardsQuery): Promise<Paginated<Card>> {
    const { items, total } = await this.deps.cards.findPage(query);
    return { items, meta: buildPaginationMeta(query, total) };
  }

  countCards(): Promise<number> {
    return this.deps.cards.count();
  }

  countCardsCreatedSince(since: Date): Promise<number> {
    return this.deps.cards.countCreatedSince(since);
  }

  async findCard(id: string): Promise<Card> {
    const card = await this.deps.cards.findById(id);
    if (!card) throw new CardNotFoundError();
    return card;
  }

  async createCard(adminId: string, input: CreateCardInput): Promise<Card> {
    const album = await this.ensureCardReferences(input);
    await this.ensureWithinAlbumCategory({ album, categoryId: input.categoryId });
    await this.ensureCodeAvailable(input.code);
    const toSave = input.status === CardStatus.ACTIVE ? await this.withDefaultBack(input) : input;
    const card = await this.saveNewCard(toSave).catch(rejectDuplicateCard(input.number));
    await this.recordChange(adminId, {
      action: 'CARD_CREATED',
      entityType: 'card',
      entityId: card.id,
    });
    return card;
  }

  async updateCard(adminId: string, id: string, input: UpdateCardInput): Promise<Card> {
    const current = await this.findCard(id);
    await this.ensureUpdatable(current, input);
    const changes =
      current.status === CardStatus.ACTIVE ? await this.publishableChanges(current, input) : input;
    const card = await this.deps.cards
      .update(id, changes)
      .catch(rejectDuplicateCard(keepOrReplace(input.number, current.number)));
    await this.recordChange(adminId, { action: 'CARD_UPDATED', entityType: 'card', entityId: id });
    return card;
  }

  async publishCard(adminId: string, id: string, input: UpdateCardInput = {}): Promise<Card> {
    const draft = await this.findCard(id);
    if (draft.status === CardStatus.ACTIVE) throw new CardAlreadyPublishedError();
    await this.ensureUpdatable(draft, input);
    const changes = await this.publishableChanges(draft, input);
    const card = await this.deps
      .runInTransaction((tx) => this.publishDraft(adminId, { id, changes }, tx))
      .catch(rejectDuplicateCard(keepOrReplace(input.number, draft.number)));
    this.deps.cardCountsCache.invalidate();
    return card;
  }

  private async publishDraft(
    adminId: string,
    { id, changes }: DraftPublication,
    tx: Transaction,
  ): Promise<Card> {
    const card = await this.deps.cards.publish(id, changes, tx);
    if (!card) throw new CardAlreadyPublishedError();
    const published = { action: 'CARD_PUBLISHED', entityType: 'card', entityId: id } as const;
    await this.deps.auditLog.record({ adminId, ...published }, tx);
    return card;
  }

  findCardDuplicates(query: CardDuplicatesQuery): Promise<CardDuplicate[]> {
    return this.deps.cards.findDuplicates(query);
  }

  async deleteCard(adminId: string, id: string): Promise<void> {
    await this.findCard(id);
    const inCollections = await this.deps.cardUsage.cardIdsInCollections([id]);
    if (inCollections.includes(id)) throw new CardInUseError();
    await this.deps.cards.softDelete(id);
    await this.recordChange(adminId, { action: 'CARD_DELETED', entityType: 'card', entityId: id });
  }

  async listCategories(query: ListCategoriesQuery): Promise<Paginated<CategoryWithCount>> {
    const { items, total } = await this.deps.categories.findPage(query);
    const counts = await this.deps.cardCounts.countByCategory(items.map(({ id }) => id));
    const withCounts = items.map((item) => ({ ...item, cardsCount: counts.get(item.id) ?? 0 }));
    return { items: withCounts, meta: buildPaginationMeta(query, total) };
  }

  async findCategory(id: string): Promise<CategoryWithCount> {
    return this.withCount(await this.requireCategory(id));
  }

  private async requireCategory(id: string): Promise<Category> {
    const category = await this.deps.categories.findById(id);
    if (!category) throw new CategoryNotFoundError();
    return category;
  }

  private async withCount(category: Category): Promise<CategoryWithCount> {
    const counts = await this.deps.cardCounts.countByCategory([category.id]);
    return { ...category, cardsCount: counts.get(category.id) ?? 0 };
  }

  async createCategory(adminId: string, input: CreateCategoryInput): Promise<CategoryWithCount> {
    await this.ensureCategory(input.parentCategoryId);
    const slug = slugify(input.name);
    await this.ensureSlugAvailable(slug);
    const category = await this.deps.categories
      .create({ ...input, slug })
      .catch((error: unknown) => rejectDuplicateSlug(error));
    await this.recordChange(adminId, {
      action: 'CATEGORY_CREATED',
      entityType: 'category',
      entityId: category.id,
    });
    return { ...category, cardsCount: 0 };
  }

  async updateCategory(
    adminId: string,
    id: string,
    input: UpdateCategoryInput,
  ): Promise<CategoryWithCount> {
    const current = await this.requireCategory(id);
    await this.ensureCategory(input.parentCategoryId);
    await this.ensureNotOwnAncestor(id, input.parentCategoryId);
    const slug = await this.slugAfterRename(current, input.name);
    const category = await this.deps.categories
      .update(id, { ...input, ...(slug && { slug }) })
      .catch((error: unknown) => rejectDuplicateSlug(error));
    await this.recordChange(adminId, {
      action: 'CATEGORY_UPDATED',
      entityType: 'category',
      entityId: id,
    });
    return this.withCount(category);
  }

  async deleteCategory(adminId: string, id: string): Promise<void> {
    await this.requireCategory(id);
    if (await this.deps.categories.isInUse(id)) throw new CategoryInUseError();
    await this.deps.categories.softDelete(id);
    await this.recordChange(adminId, {
      action: 'CATEGORY_DELETED',
      entityType: 'category',
      entityId: id,
    });
  }

  listRarities(): Promise<CatalogReference[]> {
    return this.deps.references.listRarities();
  }

  listLanguages(): Promise<CatalogReference[]> {
    return this.deps.references.listLanguages();
  }

  private async ensureUpdatable(current: Card, input: UpdateCardInput): Promise<void> {
    const albumId = keepOrReplace(input.albumId, current.albumId);
    const newAlbum = await this.ensureCardReferences(input);
    await this.ensureWithinAlbumCategory({
      album: input.albumId === undefined ? await this.albumOrNull(albumId) : newAlbum,
      categoryId: keepOrReplace(input.categoryId, current.categoryId),
    });
    await this.ensureNumberAvailable(current.id, {
      albumId,
      number: keepOrReplace(input.number, current.number),
    });
    await this.ensureCodeAvailable(input.code, current.id);
  }

  private async publishableChanges(current: Card, input: UpdateCardInput) {
    const merged = { ...current, ...input };
    ensurePublishable(merged);
    const { backImageUrl } = await this.withDefaultBack(merged);
    return { ...input, backImageUrl };
  }

  private async withDefaultBack<T extends CardToPublish>(card: T): Promise<T> {
    if (card.backImageUrl) return card;
    return { ...card, backImageUrl: await this.defaultBackFor(card.categoryId) };
  }

  private async defaultBackFor(categoryId: string | null | undefined): Promise<string | null> {
    if (!categoryId) return null;
    const backs = await this.deps.defaultBacks.read();
    const withBack = (await this.ancestorsFrom(categoryId)).find((id) => backs[id]);
    return withBack ? (backs[withBack] ?? null) : null;
  }

  private async saveNewCard(input: CreateCardInput): Promise<Card> {
    const owner = await this.findNumberOwner(input);
    if (!owner) return this.deps.cards.create(input);
    if (!owner.deletedAt) throw new CardNumberTakenError(input.number);
    return this.deps.cards.restore(owner.id, input);
  }

  private async ensureNumberAvailable(cardId: string, slot: CardNumberSlot) {
    const owner = await this.findNumberOwner(slot);
    if (!owner || owner.id === cardId) return;
    throw owner.deletedAt
      ? new CardNumberOfDeletedCardError()
      : new CardNumberTakenError(slot.number);
  }

  private async ensureCodeAvailable(code: string | null | undefined, cardId?: string) {
    if (!code) return;
    const owner = await this.deps.cards.findActiveByCode(code);
    if (owner && owner.id !== cardId) throw new CardCodeTakenError(owner.name);
  }

  private findNumberOwner({ albumId, number }: CardNumberSlot) {
    if (!albumId || !number) return Promise.resolve(null);
    return this.deps.cards.findByAlbumNumberIncludingDeleted({ albumId, number });
  }

  private async ensureCardReferences(input: CardReferences): Promise<Album | null> {
    const [album] = await Promise.all([
      this.ensureAlbum(input.albumId),
      this.ensureCategory(input.categoryId),
      this.ensureRarity(input.rarityId),
      this.ensureLanguage(input.languageId),
    ]);
    return album;
  }

  private async ensureAlbum(albumId: string | null | undefined): Promise<Album | null> {
    const album = await this.albumOrNull(albumId);
    if (albumId && !album) throw new AlbumNotFoundError();
    return album;
  }

  private albumOrNull(albumId: string | null | undefined): Promise<Album | null> {
    return albumId ? this.deps.albums.findById(albumId) : Promise.resolve(null);
  }

  private ensureRarity(rarityId: string | null | undefined): Promise<void> {
    const { references } = this.deps;
    return ensureReference(
      rarityId,
      (id) => references.rarityExists(id),
      () => new RarityNotFoundError(),
    );
  }

  private ensureLanguage(languageId: string | null | undefined): Promise<void> {
    const { references } = this.deps;
    return ensureReference(
      languageId,
      (id) => references.languageExists(id),
      () => new LanguageNotFoundError(),
    );
  }

  private async ensureSlugAvailable(slug: string, exceptId?: string) {
    if (await this.deps.categories.findActiveBySlug(slug, exceptId)) throw new SlugTakenError();
  }

  private async slugAfterRename(current: Category, name: string | undefined) {
    if (name === undefined || name === current.name) return undefined;
    const slug = slugify(name);
    if (slug !== current.slug) await this.ensureSlugAvailable(slug, current.id);
    return slug;
  }

  private ensureCategory(categoryId: string | null | undefined): Promise<void> {
    const { categories } = this.deps;
    return ensureReference(
      categoryId,
      async (id) => (await categories.findById(id)) !== null,
      () => new CategoryNotFoundError(),
    );
  }

  private async ensureWithinAlbumCategory({ album, categoryId }: CardCategory): Promise<void> {
    if (!categoryId || !album?.categoryId) return;
    const ancestors = await this.ancestorsFrom(categoryId);
    if (!ancestors.includes(album.categoryId)) throw new CardCategoryMismatchError();
  }

  private async ensureNotOwnAncestor(id: string, parentId: string | null | undefined) {
    if (!parentId) return;
    if ((await this.ancestorsFrom(parentId)).includes(id)) throw new CategoryParentInvalidError();
  }

  private async ancestorsFrom(categoryId: string): Promise<string[]> {
    const ancestors: string[] = [];
    let currentId: string | null = categoryId;
    while (currentId && !ancestors.includes(currentId)) {
      ancestors.push(currentId);
      const current: Category | null = await this.deps.categories.findById(currentId);
      currentId = current?.parentCategoryId ?? null;
    }
    return ancestors;
  }

  // Toda mudança auditada do catálogo pode mudar a contagem de cartas por categoria (ADR-083).
  private async recordChange(adminId: string, change: AuditedChange): Promise<void> {
    this.deps.cardCountsCache.invalidate();
    await this.deps.auditLog.record({ adminId, ...change });
  }
}
