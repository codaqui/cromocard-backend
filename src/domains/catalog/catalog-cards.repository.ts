import { CardStatus } from '@/generated/prisma/enums';
import { Prisma, type PrismaClient } from '@/generated/prisma/client';
import type { Transaction } from '@/lib/transaction';
import { toSkipTake } from '@/shared/utils/pagination';
import { notDeleted, softDeleteData } from '@/shared/utils/soft-delete';

import { visibleCardWhere } from './card-options/visible-card';
import type {
  CardDuplicatesQuery,
  CreateCardInput,
  ListCardsQuery,
  UpdateCardInput,
} from './catalog.validator';

const cardSelect = {
  id: true,
  name: true,
  number: true,
  code: true,
  variants: true,
  description: true,
  releaseYear: true,
  status: true,
  frontImageUrl: true,
  backImageUrl: true,
  albumId: true,
  categoryId: true,
  rarityId: true,
  languageId: true,
  album: { select: { id: true, title: true, publisher: true, year: true, totalCards: true } },
  category: { select: { id: true, name: true } },
  rarity: { select: { id: true, name: true } },
  language: { select: { id: true, name: true } },
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.CardSelect;

export type Card = Prisma.CardGetPayload<{ select: typeof cardSelect }>;

export const emptyOptionalCardFields = {
  number: null,
  code: null,
  variants: null,
  description: null,
  releaseYear: null,
  frontImageUrl: null,
  backImageUrl: null,
  albumId: null,
  categoryId: null,
  rarityId: null,
  languageId: null,
} satisfies Prisma.CardUncheckedUpdateInput;

export interface CardsPage {
  items: Card[];
  total: number;
}

export interface AlbumCardNumber {
  albumId: string;
  number: string;
}

export interface CardNumberOwner {
  id: string;
  deletedAt: Date | null;
}

export interface CardCodeOwner {
  id: string;
  name: string;
}

export interface CardDuplicate {
  id: string;
  name: string;
  number: string | null;
  code: string | null;
  status: CardStatus;
}

const DUPLICATES_LIMIT = 5;
const ACCENTED = 'áàâãäåéèêëíìîïóòôõöøúùûüýÿçñ';
const PLAIN = 'aaaaaaeeeeiiiioooooouuuuyycn';

export interface CardIdentity {
  id: string;
  name: string;
  number: string | null;
}

export async function refreshAlbumTotals(
  tx: Transaction,
  albumIds: (string | null)[],
): Promise<void> {
  const distinctAlbumIds = [...new Set(albumIds)].filter((albumId) => albumId !== null);
  for (const albumId of distinctAlbumIds) {
    const totalCards = await tx.card.count({
      where: { albumId, ...visibleCardWhere },
    });
    await tx.album.update({ where: { id: albumId }, data: { totalCards } });
  }
}

export interface CardsRepository {
  findPage(query: ListCardsQuery): Promise<CardsPage>;
  findById(id: string): Promise<Card | null>;
  findByAlbumNumberIncludingDeleted(key: AlbumCardNumber): Promise<CardNumberOwner | null>;
  findActiveByCode(code: string): Promise<CardCodeOwner | null>;
  create(input: CreateCardInput): Promise<Card>;
  restore(id: string, input: CreateCardInput): Promise<Card>;
  update(id: string, input: UpdateCardInput): Promise<Card>;
  publish(id: string, changes: UpdateCardInput): Promise<Card>;
  findDuplicates(query: CardDuplicatesQuery): Promise<CardDuplicate[]>;
  softDelete(id: string): Promise<void>;
  findActiveIdentities(ids: string[]): Promise<CardIdentity[]>;
  softDeleteMany(ids: string[], tx: Transaction): Promise<void>;
  countByAlbum(albumId: string): Promise<number>;
  count(): Promise<number>;
  countCreatedSince(since: Date): Promise<number>;
}

function buildSearchFilter(q?: string): Prisma.CardWhereInput {
  if (!q) return {};

  return {
    OR: [
      { name: { contains: q, mode: 'insensitive' } },
      { number: { contains: q, mode: 'insensitive' } },
      { code: { contains: q, mode: 'insensitive' } },
    ],
  };
}

function buildCardsFilter({ q, albumId, categoryId, rarityId, year, status }: ListCardsQuery) {
  return {
    ...notDeleted,
    ...(status && { status }),
    ...buildSearchFilter(q),
    ...(albumId && { albumId }),
    ...(categoryId && { categoryId }),
    ...(rarityId && { rarityId }),
    ...(year && { album: { year } }),
  } satisfies Prisma.CardWhereInput;
}

export class PrismaCardsRepository implements CardsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findPage(query: ListCardsQuery): Promise<CardsPage> {
    const where = buildCardsFilter(query);

    const [items, total] = await this.prisma.$transaction([
      this.prisma.card.findMany({
        where,
        select: cardSelect,
        orderBy: [{ album: { title: 'asc' } }, { number: 'asc' }, { name: 'asc' }],
        ...toSkipTake(query),
      }),
      this.prisma.card.count({ where }),
    ]);

    return { items, total };
  }

  findById(id: string): Promise<Card | null> {
    return this.prisma.card.findFirst({ where: { id, ...notDeleted }, select: cardSelect });
  }

  findByAlbumNumberIncludingDeleted(key: AlbumCardNumber): Promise<CardNumberOwner | null> {
    return this.prisma.card.findUnique({
      where: { albumId_number: key },
      select: { id: true, deletedAt: true },
    });
  }

  findActiveByCode(code: string): Promise<CardCodeOwner | null> {
    return this.prisma.card.findFirst({
      where: { code, ...notDeleted },
      select: { id: true, name: true },
    });
  }

  create(input: CreateCardInput): Promise<Card> {
    return this.prisma.$transaction(async (tx) => {
      const card = await tx.card.create({ data: input, select: cardSelect });
      await refreshAlbumTotals(tx, [card.albumId]);
      return card;
    });
  }

  restore(id: string, input: CreateCardInput): Promise<Card> {
    return this.prisma.$transaction(async (tx) => {
      const card = await tx.card.update({
        where: { id },
        data: { ...emptyOptionalCardFields, ...input, deletedAt: null },
        select: cardSelect,
      });
      await refreshAlbumTotals(tx, [card.albumId]);
      return card;
    });
  }

  update(id: string, input: UpdateCardInput): Promise<Card> {
    return this.prisma.$transaction(async (tx) => {
      const previous = await tx.card.findUniqueOrThrow({
        where: { id },
        select: { albumId: true },
      });
      const card = await tx.card.update({ where: { id }, data: input, select: cardSelect });
      await refreshAlbumTotals(tx, [previous.albumId, card.albumId]);
      return card;
    });
  }

  publish(id: string, changes: UpdateCardInput): Promise<Card> {
    return this.prisma.$transaction(async (tx) => {
      const previous = await tx.card.findUniqueOrThrow({
        where: { id },
        select: { albumId: true },
      });
      const card = await tx.card.update({
        where: { id },
        data: { ...changes, status: CardStatus.ACTIVE },
        select: cardSelect,
      });
      await refreshAlbumTotals(tx, [previous.albumId, card.albumId]);
      return card;
    });
  }

  findDuplicates({ name, albumId, excludeId }: CardDuplicatesQuery): Promise<CardDuplicate[]> {
    const normalized = (column: Prisma.Sql) =>
      Prisma.sql`translate(lower(${column}), ${ACCENTED}, ${PLAIN})`;
    return this.prisma.$queryRaw<CardDuplicate[]>`
      SELECT id, name, number, code, status
        FROM cards
       WHERE deleted_at IS NULL
         AND album_id IS NOT DISTINCT FROM ${albumId ?? null}::uuid
         AND id IS DISTINCT FROM ${excludeId ?? null}::uuid
         AND ${normalized(Prisma.sql`name`)} = ${normalized(Prisma.sql`${name}`)}
       ORDER BY number NULLS LAST, name
       LIMIT ${DUPLICATES_LIMIT}`;
  }

  async softDelete(id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const { albumId } = await tx.card.update({
        where: { id },
        data: softDeleteData(),
        select: { albumId: true },
      });
      await refreshAlbumTotals(tx, [albumId]);
    });
  }

  findActiveIdentities(ids: string[]): Promise<CardIdentity[]> {
    return this.prisma.card.findMany({
      where: { id: { in: ids }, ...notDeleted },
      select: { id: true, name: true, number: true },
    });
  }

  async softDeleteMany(ids: string[], tx: Transaction): Promise<void> {
    const where = { id: { in: ids }, ...notDeleted };
    const affected = await tx.card.findMany({ where, select: { albumId: true } });
    await tx.card.updateMany({ where, data: softDeleteData() });
    await refreshAlbumTotals(
      tx,
      affected.map(({ albumId }) => albumId),
    );
  }

  countByAlbum(albumId: string): Promise<number> {
    return this.prisma.card.count({ where: { albumId, ...notDeleted } });
  }

  count(): Promise<number> {
    return this.prisma.card.count({ where: visibleCardWhere });
  }

  countCreatedSince(since: Date): Promise<number> {
    return this.prisma.card.count({ where: { ...visibleCardWhere, createdAt: { gte: since } } });
  }
}
