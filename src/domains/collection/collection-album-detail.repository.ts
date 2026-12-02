import { visibleCardSql } from '@/domains/catalog/card-options/card-options.module';
import { Prisma, type PrismaClient } from '@/generated/prisma/client';
import type { CollectionCardStatus } from '@/generated/prisma/enums';
import type { Transaction } from '@/lib/transaction';
import { notDeleted } from '@/shared/utils/soft-delete';
import { escapeLikePattern } from '@/shared/utils/text-search';
import type { DateRange } from '@/shared/utils/time-zone';

import { categorySubtree } from './collection-cards.repository';
import { activeAlbumsOf, OWNED_STATUSES } from './collection.repository';

export interface AlbumCategory {
  id: string;
  name: string;
}

export interface CollectionAlbumRecord {
  collectionId: string;
  albumId: string;
  title: string;
  publisher: string | null;
  coverUrl: string | null;
  totalCards: number;
  category: AlbumCategory | null;
}

export interface AlbumScope {
  collectionId: string;
  albumId: string;
}

/** Cartas que cada aba lista: Possuo conta as repetidas, e `duplicateCards` conta cartas, não cópias. */
export interface AlbumCardCounts {
  all: number;
  owned: number;
  missing: number;
  duplicateCards: number;
  /** Cópias além da primeira das repetidas: o "REPETIDAS <n> a mais" do cabeçalho (CCD019 R10). */
  extraCopies: number;
}

export interface CollectionAlbumOption {
  albumId: string;
  title: string;
}

export interface AlbumCardRow {
  cardId: string;
  number: string | null;
  name: string;
  description: string | null;
  variant: string | null;
  frontImageUrl: string | null;
  status: CollectionCardStatus;
  quantity: number;
  averageCents: number | null;
}

export interface AlbumCardsPageQuery {
  skip: number;
  take: number;
  priceWindow: DateRange;
}

export interface CardElements {
  q?: string;
  number?: string;
  rarityId?: string;
  languageId?: string;
}

export interface AlbumCardsFilter extends CardElements {
  status?: CollectionCardStatus;
  categoryId?: string;
}

export interface AlbumCardsPage {
  rows: AlbumCardRow[];
  total: number;
}

export interface CollectionAlbumDetailRepository {
  findAlbum(userId: string, albumId: string): Promise<CollectionAlbumRecord | null>;
  countByStatus(scope: AlbumScope): Promise<AlbumCardCounts>;
  findOwnedCardIds(scope: AlbumScope): Promise<string[]>;
  findCollectionAlbums(collectionId: string): Promise<CollectionAlbumOption[]>;
  findCardsPage(
    scope: AlbumScope,
    filter: AlbumCardsFilter,
    page: AlbumCardsPageQuery,
  ): Promise<AlbumCardsPage>;
}

const albumHeaderSelect = {
  collectionId: true,
  album: {
    select: {
      id: true,
      title: true,
      publisher: true,
      coverUrl: true,
      totalCards: true,
      category: { select: { id: true, name: true, deletedAt: true } },
    },
  },
} satisfies Prisma.UserAlbumSelect;

type AlbumHeader = Prisma.UserAlbumGetPayload<{ select: typeof albumHeaderSelect }>;

function toAlbumRecord({ collectionId, album }: AlbumHeader): CollectionAlbumRecord {
  const { id, category, ...header } = album;
  const activeCategory = category && !category.deletedAt ? category : null;
  return {
    collectionId,
    albumId: id,
    ...header,
    category: activeCategory && { id: activeCategory.id, name: activeCategory.name },
  };
}

const ownedStatuses = Prisma.sql`${OWNED_STATUSES}::collection_card_status[]`;
const isMissing = Prisma.sql`(m.status IS NULL OR m.status = 'MISSING')`;

const statusCondition: Record<CollectionCardStatus, Prisma.Sql> = {
  OWNED: Prisma.sql`m.status = ANY(${ownedStatuses})`,
  DUPLICATE: Prisma.sql`m.status = 'DUPLICATE'`,
  MISSING: isMissing,
};

/** A carta sem marcação do cliente entra pelo LEFT JOIN e conta como faltante (L4). */
function markingJoin(collectionId: string): Prisma.Sql {
  return Prisma.sql`
      FROM cards c
      LEFT JOIN collection_cards m ON m.card_id = c.id
                                  AND m.collection_id = ${collectionId}::uuid
                                  AND m.deleted_at IS NULL`;
}

const withinCategory = (categoryId: string) => Prisma.sql`
      COALESCE(c.category_id, (SELECT a.category_id FROM albums a WHERE a.id = c.album_id))
        IN (${categorySubtree(categoryId)})`;

const nameOrNumberLike = (q: string) => {
  const pattern = `%${escapeLikePattern(q)}%`;
  return Prisma.sql`(c.name ILIKE ${pattern} OR c.number ILIKE ${pattern})`;
};

const sameNumber = (number: string) => Prisma.sql`ltrim(c.number, '0') = ltrim(${number}, '0')`;

function elementConditions({ q, number, rarityId, languageId }: CardElements): Prisma.Sql[] {
  return [
    ...(q ? [nameOrNumberLike(q)] : []),
    ...(number ? [sameNumber(number)] : []),
    ...(rarityId ? [Prisma.sql`c.rarity_id = ${rarityId}::uuid`] : []),
    ...(languageId ? [Prisma.sql`c.language_id = ${languageId}::uuid`] : []),
  ];
}

function cardsWhere(albumId: string, filter: AlbumCardsFilter = {}): Prisma.Sql {
  const { status, categoryId } = filter;
  const conditions = [
    Prisma.sql`c.album_id = ${albumId}::uuid`,
    visibleCardSql('c'),
    ...(status ? [statusCondition[status]] : []),
    ...(categoryId ? [withinCategory(categoryId)] : []),
    ...elementConditions(filter),
  ];
  return Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}`;
}

/** Só as vendas da janela entram no preço médio (EA-061-05, L7). */
function salesAverageJoin({ from, to }: DateRange): Prisma.Sql {
  return Prisma.sql`
      LEFT JOIN LATERAL (
            SELECT ROUND(AVG(ph.price) * 100)::bigint AS cents
              FROM price_history ph
             WHERE ph.card_id = c.id
               AND ph.deleted_at IS NULL
               AND ph.source = 'SALE'
               AND ph.reference_date > ${from}::date
               AND ph.reference_date <= ${to}::date
           ) avg_price ON true`;
}

const cardColumns = Prisma.sql`
    SELECT c.id::text AS "cardId", c.number, c.name, c.description,
           NULLIF(btrim(split_part(c.variants, ',', 1)), '') AS variant,
           c.front_image_url AS "frontImageUrl",
           CASE WHEN ${isMissing} THEN 'MISSING' ELSE m.status::text END AS status,
           CASE WHEN ${isMissing} THEN 0 ELSE m.quantity END::int AS quantity,
           avg_price.cents AS "averageCents"`;

/** Ordem natural do número ("#2" antes de "#10"); o texto e o id desempatam, para a paginação ser estável. */
const naturalNumberOrder = Prisma.sql`
     ORDER BY NULLIF(regexp_replace(c.number, '[^0-9]', '', 'g'), '')::numeric NULLS LAST,
              c.number NULLS LAST, c.id`;

type RawCardRow = Omit<AlbumCardRow, 'averageCents'> & { averageCents: bigint | null };

const toCardRow = ({ averageCents, ...row }: RawCardRow): AlbumCardRow => ({
  ...row,
  averageCents: averageCents === null ? null : Number(averageCents),
});

type RawQueryClient = Pick<Transaction, '$queryRaw'>;

/** A mesma contagem das abas serve ao cabeçalho e, dentro da transação, ao recálculo do progresso (CCD014). */
export async function countAlbumCards(
  client: RawQueryClient,
  { collectionId, albumId }: AlbumScope,
): Promise<AlbumCardCounts> {
  const [counts] = await client.$queryRaw<[Omit<AlbumCardCounts, 'missing'>]>`
      SELECT count(*)::int AS "all",
             count(*) FILTER (WHERE m.status = ANY(${ownedStatuses}))::int AS owned,
             count(*) FILTER (WHERE m.status = 'DUPLICATE')::int AS "duplicateCards",
             coalesce(sum(m.quantity - 1) FILTER (WHERE m.status = 'DUPLICATE'), 0)::int
               AS "extraCopies"
        ${markingJoin(collectionId)}
        ${cardsWhere(albumId)}`;
  return { ...counts, missing: counts.all - counts.owned };
}

export class PrismaCollectionAlbumDetailRepository implements CollectionAlbumDetailRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findAlbum(userId: string, albumId: string): Promise<CollectionAlbumRecord | null> {
    const found = await this.prisma.userAlbum.findFirst({
      where: { albumId, ...notDeleted, album: notDeleted, collection: { userId, ...notDeleted } },
      select: albumHeaderSelect,
    });
    return found && toAlbumRecord(found);
  }

  countByStatus(scope: AlbumScope): Promise<AlbumCardCounts> {
    return countAlbumCards(this.prisma, scope);
  }

  /** As cartas possuídas (e as repetidas) do álbum, cada uma uma vez, para o valor estimado (CCD019 L10). */
  async findOwnedCardIds({ collectionId, albumId }: AlbumScope): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<{ cardId: string }[]>`
      SELECT c.id::text AS "cardId" ${markingJoin(collectionId)} ${cardsWhere(albumId, { status: 'OWNED' })}`;
    return rows.map(({ cardId }) => cardId);
  }

  async findCollectionAlbums(collectionId: string): Promise<CollectionAlbumOption[]> {
    const albums = await this.prisma.userAlbum.findMany({
      where: activeAlbumsOf(collectionId),
      select: { albumId: true, album: { select: { title: true } } },
      orderBy: [{ album: { title: 'asc' } }, { albumId: 'asc' }],
    });
    return albums.map(({ albumId, album }) => ({ albumId, title: album.title }));
  }

  async findCardsPage(
    { collectionId, albumId }: AlbumScope,
    filter: AlbumCardsFilter,
    { skip, take, priceWindow }: AlbumCardsPageQuery,
  ): Promise<AlbumCardsPage> {
    const joins = markingJoin(collectionId);
    const where = cardsWhere(albumId, filter);
    const [rows, [{ total }]] = await Promise.all([
      this.prisma.$queryRaw<RawCardRow[]>`${cardColumns} ${joins} ${salesAverageJoin(priceWindow)}
        ${where} ${naturalNumberOrder} LIMIT ${take} OFFSET ${skip}`,
      this.prisma.$queryRaw<[{ total: number }]>`SELECT count(*)::int AS total ${joins} ${where}`,
    ]);
    return { rows: rows.map(toCardRow), total };
  }
}
