import type { PrismaClient } from '@/generated/prisma/client';
import { notDeleted } from '@/shared/utils/soft-delete';

import { emptyOptionalCardFields, refreshAlbumTotals } from './catalog-cards.repository';

export interface NamedReference {
  id: string;
  name: string;
}

export interface AlbumReference extends NamedReference {
  categoryId: string | null;
}

export interface CardNumberRecord {
  id: string;
  albumId: string | null;
  number: string | null;
  deletedAt: Date | null;
}

export interface ImportedCard {
  restoreId?: string;
  name: string;
  number: string | null;
  albumId: string | null;
  categoryId: string | null;
  rarityId: string | null;
  languageId: string | null;
}

export interface CatalogImportRepository {
  findAlbumsByTitles(titles: string[]): Promise<AlbumReference[]>;
  findCategoriesByNames(names: string[]): Promise<NamedReference[]>;
  findCategoryParents(): Promise<Map<string, string | null>>;
  findRarities(): Promise<NamedReference[]>;
  findLanguagesByCode(): Promise<NamedReference[]>;
  findCardNumbersIncludingDeleted(albumIds: string[]): Promise<CardNumberRecord[]>;
  saveCards(cards: ImportedCard[]): Promise<void>;
}

function withoutRestoreId({ restoreId: _restoreId, ...card }: ImportedCard) {
  return card;
}

export class PrismaCatalogImportRepository implements CatalogImportRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findAlbumsByTitles(titles: string[]): Promise<AlbumReference[]> {
    const albums = await this.prisma.album.findMany({
      where: { ...notDeleted, title: { in: titles, mode: 'insensitive' } },
      select: { id: true, title: true, categoryId: true },
    });
    return albums.map(({ id, title, categoryId }) => ({ id, name: title, categoryId }));
  }

  findCategoriesByNames(names: string[]): Promise<NamedReference[]> {
    return this.prisma.category.findMany({
      where: { ...notDeleted, name: { in: names, mode: 'insensitive' } },
      select: { id: true, name: true },
    });
  }

  async findCategoryParents(): Promise<Map<string, string | null>> {
    const categories = await this.prisma.category.findMany({
      where: notDeleted,
      select: { id: true, parentCategoryId: true },
    });
    return new Map(categories.map(({ id, parentCategoryId }) => [id, parentCategoryId]));
  }

  findRarities(): Promise<NamedReference[]> {
    return this.prisma.rarity.findMany({ where: notDeleted, select: { id: true, name: true } });
  }

  async findLanguagesByCode(): Promise<NamedReference[]> {
    const languages = await this.prisma.language.findMany({
      where: notDeleted,
      select: { id: true, code: true },
    });
    return languages.map(({ id, code }) => ({ id, name: code }));
  }

  findCardNumbersIncludingDeleted(albumIds: string[]): Promise<CardNumberRecord[]> {
    return this.prisma.card.findMany({
      where: { albumId: { in: albumIds }, number: { not: null } },
      select: { id: true, albumId: true, number: true, deletedAt: true },
    });
  }

  async saveCards(cards: ImportedCard[]): Promise<void> {
    const created = cards.filter(({ restoreId }) => !restoreId).map(withoutRestoreId);
    const restored = cards.filter(({ restoreId }) => restoreId);

    await this.prisma.$transaction(async (tx) => {
      await tx.card.createMany({ data: created });
      for (const card of restored) {
        await tx.card.update({
          where: { id: card.restoreId },
          data: {
            ...emptyOptionalCardFields,
            frontImageUrl: null,
            ...withoutRestoreId(card),
            deletedAt: null,
          },
        });
      }
      await refreshAlbumTotals(
        tx,
        cards.map(({ albumId }) => albumId),
      );
    });
  }
}
