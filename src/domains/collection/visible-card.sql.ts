import { Prisma } from '@/generated/prisma/client';
import { CardStatus } from '@/generated/prisma/enums';

export function visibleCardSql(alias: string): Prisma.Sql {
  const card = Prisma.raw(alias);
  return Prisma.sql`${card}.deleted_at IS NULL AND ${card}.status = ${CardStatus.ACTIVE}::card_status`;
}
