import type { Prisma } from '@/generated/prisma/client';
import { notDeleted } from '@/shared/utils/soft-delete';

import { visibleCardWhere } from './visible-card';

export const activeCardWhere = {
  ...visibleCardWhere,
  AND: [
    { OR: [{ albumId: null }, { album: notDeleted }] },
    { OR: [{ categoryId: null }, { category: notDeleted }] },
  ],
} satisfies Prisma.CardWhereInput;
