import { CsvInvalidError, rejectDuplicateNumber } from './catalog.errors';
import type { CardCountsCache, CatalogAuditLog } from './catalog.ports';
import { type CardImportRow, parseCardImport } from './catalog-import.parser';
import type { CatalogImportRepository } from './catalog-import.repository';
import {
  type CategoryTree,
  categoriesOfAlbums,
  checkCategories,
  checkNumbers,
  errorsInLineOrder,
  indexByName,
  type ReferenceIndexes,
  resolveReferences,
  type ResolvedRow,
} from './catalog-import.rows';

interface LoadedReferences {
  indexes: ReferenceIndexes;
  categoryTree: CategoryTree;
}

export interface CardImportResult {
  created: number;
}

function distinctValues(rows: CardImportRow[], column: 'album_title' | 'category'): string[] {
  return [...new Set(rows.flatMap((row) => (row[column] ? [row[column]] : [])))];
}

function albumIdsOf(rows: ResolvedRow[]): string[] {
  return [...new Set(rows.flatMap(({ card }) => (card.albumId ? [card.albumId] : [])))];
}

export class CatalogImportService {
  constructor(
    private readonly repository: CatalogImportRepository,
    private readonly auditLog: CatalogAuditLog,
    private readonly cardCountsCache: CardCountsCache,
  ) {}

  async importCards(adminId: string, content: Buffer): Promise<CardImportResult> {
    const { rows, errors } = parseCardImport(content);
    const resolved = await this.resolveRows(rows);
    const problems = errorsInLineOrder([...errors, ...resolved]);
    if (problems.length > 0) throw new CsvInvalidError(problems);

    const cards = resolved.map(({ card }) => card);
    await this.repository.saveCards(cards).catch(rejectDuplicateNumber);
    this.cardCountsCache.invalidate();
    await this.auditLog.record({
      adminId,
      action: 'CARDS_IMPORTED',
      entityType: 'card',
      details: { created: cards.length },
    });
    return { created: cards.length };
  }

  private async resolveRows(rows: CardImportRow[]): Promise<ResolvedRow[]> {
    const { indexes, categoryTree } = await this.loadIndexes(rows);
    const withReferences = rows.map((row) => resolveReferences(row, indexes));
    const existing = await this.repository.findCardNumbersIncludingDeleted(
      albumIdsOf(withReferences),
    );
    return checkNumbers(checkCategories(withReferences, categoryTree), existing);
  }

  private async loadIndexes(rows: CardImportRow[]): Promise<LoadedReferences> {
    const [albums, categories, rarities, languages, parents] = await Promise.all([
      this.repository.findAlbumsByTitles(distinctValues(rows, 'album_title')),
      this.repository.findCategoriesByNames(distinctValues(rows, 'category')),
      this.repository.findRarities(),
      this.repository.findLanguagesByCode(),
      this.repository.findCategoryParents(),
    ]);

    const indexes = {
      album_title: indexByName(albums),
      category: indexByName(categories),
      rarity: indexByName(rarities),
      language: indexByName(languages),
    };
    return { indexes, categoryTree: { albums: categoriesOfAlbums(albums), parents } };
  }
}
