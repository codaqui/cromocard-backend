import { Prisma } from '@/generated/prisma/client';
import { CardStatus } from '@/generated/prisma/enums';
import { notDeleted } from '@/shared/utils/soft-delete';

export const visibleCardWhere = {
  ...notDeleted,
  status: CardStatus.ACTIVE,
} satisfies Prisma.CardWhereInput;

export type CardAlias = 'c' | 'card';

export function visibleCardSql(alias: CardAlias): Prisma.Sql {
  const card = Prisma.raw(alias);
  return Prisma.sql`${card}.deleted_at IS NULL AND ${card}.status = ${visibleCardWhere.status}::card_status`;
}
