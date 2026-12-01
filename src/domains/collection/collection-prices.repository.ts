import { visibleCardSql } from '@/domains/catalog/card-options/card-options.module';
import { Prisma, type PrismaClient } from '@/generated/prisma/client';
import type { DateRange } from '@/shared/utils/time-zone';

import type { AlbumValuesInCents, CardPricesInCents, CollectionPrices } from './collection-prices';
import { OWNED_STATUSES } from './collection.repository';

export interface CardCentsRow {
  cardId: string;
  cents: bigint;
}

export interface AlbumCentsRow {
  albumId: string;
  cents: bigint;
}

export const toCardPrices = (rows: CardCentsRow[]): CardPricesInCents =>
  new Map(rows.map(({ cardId, cents }) => [cardId, Number(cents)]));

const toAlbumValues = (rows: AlbumCentsRow[]): AlbumValuesInCents =>
  new Map(rows.map(({ albumId, cents }) => [albumId, Number(cents)]));

function saleAverageOf({ from, to }: DateRange): Prisma.Sql {
  return Prisma.sql`
              SELECT ROUND(AVG(ph.price) * 100)::bigint AS cents
                FROM price_history ph
               WHERE ph.card_id = c.id
                 AND ph.deleted_at IS NULL
                 AND ph.source = 'SALE'
                 AND ph.reference_date > ${from}::date
                 AND ph.reference_date <= ${to}::date`;
}

export class PrismaCollectionPrices implements CollectionPrices {
  constructor(private readonly prisma: PrismaClient) {}

  async averagePrices(cardIds: string[], { from, to }: DateRange): Promise<CardPricesInCents> {
    const rows = await this.prisma.$queryRaw<CardCentsRow[]>`
      SELECT card_id::text AS "cardId", ROUND(AVG(price) * 100)::bigint AS cents
        FROM price_history
       WHERE deleted_at IS NULL
         AND source = 'SALE'
         AND card_id = ANY(${cardIds}::uuid[])
         AND reference_date > ${from}::date
         AND reference_date <= ${to}::date
       GROUP BY card_id`;
    return toCardPrices(rows);
  }

  async averagePricesByAlbum(collectionId: string, range: DateRange): Promise<AlbumValuesInCents> {
    const rows = await this.prisma.$queryRaw<AlbumCentsRow[]>`
      SELECT c.album_id::text AS "albumId", SUM(avg_price.cents)::bigint AS cents
        FROM collection_cards cc
        JOIN cards c ON c.id = cc.card_id AND ${visibleCardSql('c')}
        JOIN albums a ON a.id = c.album_id AND a.deleted_at IS NULL
        JOIN user_albums ua ON ua.album_id = a.id
                           AND ua.collection_id = cc.collection_id
                           AND ua.deleted_at IS NULL
        JOIN LATERAL (${saleAverageOf(range)}) avg_price ON avg_price.cents IS NOT NULL
       WHERE cc.collection_id = ${collectionId}::uuid
         AND cc.deleted_at IS NULL
         AND cc.status = ANY(${OWNED_STATUSES}::collection_card_status[])
       GROUP BY c.album_id`;
    return toAlbumValues(rows);
  }
}
