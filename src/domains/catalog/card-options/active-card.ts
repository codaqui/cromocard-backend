import type { Prisma } from '@/generated/prisma/client';
import { CardStatus } from '@/generated/prisma/enums';
import { notDeleted } from '@/shared/utils/soft-delete';

export const activeCardWhere = {
  ...notDeleted,
  status: CardStatus.ACTIVE,
  AND: [
    { OR: [{ albumId: null }, { album: notDeleted }] },
    { OR: [{ categoryId: null }, { category: notDeleted }] },
  ],
} satisfies Prisma.CardWhereInput;
