import type { ErrorDetail } from '@/shared/errors/app-error';

import { CARD_CATEGORY_MISMATCH_MESSAGE } from './catalog.errors';
import type { CardImportColumn, CardImportRow, LineErrors } from './catalog-import.parser';
import type {
  AlbumReference,
  CardNumberRecord,
  ImportedCard,
  NamedReference,
} from './catalog-import.repository';

export type NameIndex = Map<string, string[]>;

type ReferenceColumn = Extract<
  CardImportColumn,
  'album_title' | 'category' | 'rarity' | 'language'
>;

export type ReferenceIndexes = Record<ReferenceColumn, NameIndex>;

export interface ResolvedRow extends LineErrors {
  card: ImportedCard;
}

interface ResolvedReference {
  id: string | null;
  error?: ErrorDetail;
}

const REFERENCE_GROUPS: Record<ReferenceColumn, string> = {
  album_title: 'álbuns',
  category: 'categorias',
  rarity: 'raridades',
  language: 'idiomas (use o código, como pt-BR)',
};

export function indexByName(references: NamedReference[]): NameIndex {
  const index: NameIndex = new Map();
  references.forEach(({ id, name }) => {
    const key = name.toLowerCase();
    index.set(key, [...(index.get(key) ?? []), id]);
  });
  return index;
}

function resolveReference(
  row: CardImportRow,
  column: ReferenceColumn,
  index: NameIndex,
): ResolvedReference {
  const value = row[column];
  if (!value) return { id: null };

  const ids = index.get(value.toLowerCase()) ?? [];
  if (ids.length === 1) return { id: ids[0] ?? null };

  const problem = ids.length === 0 ? 'não existe em' : 'aparece mais de uma vez em';
  const message = `"${value}" ${problem} ${REFERENCE_GROUPS[column]}`;
  return { id: null, error: { field: `${row.line}.${column}`, message } };
}

export function resolveReferences(row: CardImportRow, indexes: ReferenceIndexes): ResolvedRow {
  const album = resolveReference(row, 'album_title', indexes.album_title);
  const category = resolveReference(row, 'category', indexes.category);
  const rarity = resolveReference(row, 'rarity', indexes.rarity);
  const language = resolveReference(row, 'language', indexes.language);

  return {
    line: row.line,
    card: {
      name: row.name,
      number: row.number ?? null,
      albumId: album.id,
      categoryId: category.id,
      rarityId: rarity.id,
      languageId: language.id,
    },
    errors: [album, category, rarity, language].flatMap(({ error }) => (error ? [error] : [])),
  };
}

export type AlbumCategories = Map<string, string | null>;

export function categoriesOfAlbums(albums: AlbumReference[]): AlbumCategories {
  return new Map(albums.map(({ id, categoryId }) => [id, categoryId]));
}

export type CategoryParents = Map<string, string | null>;

export interface CategoryTree {
  albums: AlbumCategories;
  parents: CategoryParents;
}

function ancestorsOf(categoryId: string, parents: CategoryParents): string[] {
  const chain: string[] = [];
  let currentId: string | null = categoryId;
  while (currentId && !chain.includes(currentId)) {
    chain.push(currentId);
    currentId = parents.get(currentId) ?? null;
  }
  return chain;
}

function checkRowCategory(row: ResolvedRow, { albums, parents }: CategoryTree): ResolvedRow {
  const { albumId, categoryId } = row.card;
  const albumCategoryId = albumId ? albums.get(albumId) : null;
  if (!categoryId || !albumCategoryId) return row;
  if (ancestorsOf(categoryId, parents).includes(albumCategoryId)) return row;

  const error = { field: `${row.line}.category`, message: CARD_CATEGORY_MISMATCH_MESSAGE };
  return { ...row, errors: [...row.errors, error] };
}

export function checkCategories(rows: ResolvedRow[], tree: CategoryTree): ResolvedRow[] {
  return rows.map((row) => checkRowCategory(row, tree));
}

function numberKey(albumId: string, number: string): string {
  return `${albumId}:${number}`;
}

type NumberedCard = CardNumberRecord & AlbumNumber;

interface AlbumNumber {
  albumId: string;
  number: string;
}

function hasAlbumNumber(owner: CardNumberRecord): owner is NumberedCard {
  return owner.albumId !== null && owner.number !== null;
}

function withNumberError(row: ResolvedRow, message: string): ResolvedRow {
  return { ...row, errors: [...row.errors, { field: `${row.line}.number`, message }] };
}

function checkRowNumber(
  row: ResolvedRow,
  owners: Map<string, CardNumberRecord>,
  seen: Set<string>,
): ResolvedRow {
  const { albumId, number } = row.card;
  if (!albumId || !number) return row;

  const key = numberKey(albumId, number);
  const repeated = seen.has(key);
  seen.add(key);
  if (repeated) return withNumberError(row, 'Número repetido no arquivo para o mesmo álbum');

  const owner = owners.get(key);
  if (owner && !owner.deletedAt) return withNumberError(row, 'Número já usado no álbum');
  return owner ? { ...row, card: { ...row.card, restoreId: owner.id } } : row;
}

export function checkNumbers(rows: ResolvedRow[], existing: CardNumberRecord[]): ResolvedRow[] {
  const owners = new Map(
    existing.filter(hasAlbumNumber).map((owner) => [numberKey(owner.albumId, owner.number), owner]),
  );
  const seen = new Set<string>();
  return rows.map((row) => checkRowNumber(row, owners, seen));
}

export function errorsInLineOrder(lines: LineErrors[]): ErrorDetail[] {
  return [...lines]
    .sort((first, second) => first.line - second.line)
    .flatMap(({ errors }) => errors);
}
