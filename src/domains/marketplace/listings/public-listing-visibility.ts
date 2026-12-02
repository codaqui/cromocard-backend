import { visibleCardWhere } from '@/domains/catalog/card-options/card-options.module';
import type { Prisma } from '@/generated/prisma/client';
import { ListingStatus, UserStatus } from '@/generated/prisma/enums';
import { notDeleted } from '@/shared/utils/soft-delete';

export const publicListingWhere: Prisma.ListingWhereInput = {
  ...notDeleted,
  status: ListingStatus.ACTIVE,
  availableQuantity: { gt: 0 },
  seller: { is: { ...notDeleted, status: UserStatus.ACTIVE } },
  card: { is: visibleCardWhere },
};
