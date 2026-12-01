import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import type { ListingStatus, OrderStatus } from '@/generated/prisma/enums';
import type { Transaction } from '@/lib/transaction';
import { notDeleted, softDeleteData } from '@/shared/utils/soft-delete';

import type { UpdateListingInput } from './seller-listings.validator';

const sellerListingDetailSelect = {
  id: true,
  status: true,
  price: true,
  availableQuantity: true,
  description: true,
  createdAt: true,
  updatedAt: true,
  card: {
    select: { id: true, name: true, frontImageUrl: true, album: { select: { title: true } } },
  },
  condition: { select: { id: true, name: true } },
  photos: {
    where: notDeleted,
    select: { url: true, sortOrder: true },
    orderBy: { sortOrder: 'asc' },
  },
} satisfies Prisma.ListingSelect;

export type SellerListingDetailRecord = Prisma.ListingGetPayload<{
  select: typeof sellerListingDetailSelect;
}>;

export interface OwnedListingKey {
  listingId: string;
  sellerId: string;
}

export interface ListingPhotoRecord {
  url: string;
  sortOrder: number;
}

export interface SellerListingActionsRepository {
  findOwned(key: OwnedListingKey, tx?: Transaction): Promise<SellerListingDetailRecord | null>;
  lockOwned(key: OwnedListingKey, tx: Transaction): Promise<SellerListingDetailRecord | null>;
  countOrders(listingId: string, statuses: OrderStatus[], tx: Transaction): Promise<number>;
  update(
    listingId: string,
    input: UpdateListingInput,
    tx: Transaction,
  ): Promise<SellerListingDetailRecord>;
  setStatus(
    listingId: string,
    status: ListingStatus,
    tx: Transaction,
  ): Promise<SellerListingDetailRecord>;
  softDelete(listingId: string, tx: Transaction): Promise<void>;
}

const isSamePhoto = (a: ListingPhotoRecord) => (b: ListingPhotoRecord) =>
  a.url === b.url && a.sortOrder === b.sortOrder;

const toPhotoRecords = (urls: string[]): ListingPhotoRecord[] =>
  urls.map((url, sortOrder) => ({ url, sortOrder }));

export class PrismaSellerListingActionsRepository implements SellerListingActionsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  findOwned(
    { listingId, sellerId }: OwnedListingKey,
    tx: Transaction = this.prisma,
  ): Promise<SellerListingDetailRecord | null> {
    return tx.listing.findFirst({
      where: { id: listingId, sellerId, ...notDeleted },
      select: sellerListingDetailSelect,
    });
  }

  async lockOwned(
    key: OwnedListingKey,
    tx: Transaction,
  ): Promise<SellerListingDetailRecord | null> {
    await tx.$executeRaw`SELECT 1 FROM listings WHERE id = ${key.listingId}::uuid FOR UPDATE`;
    return this.findOwned(key, tx);
  }

  countOrders(listingId: string, statuses: OrderStatus[], tx: Transaction): Promise<number> {
    return tx.order.count({ where: { listingId, status: { in: statuses }, ...notDeleted } });
  }

  async update(
    listingId: string,
    { photoUrls, ...fields }: UpdateListingInput,
    tx: Transaction,
  ): Promise<SellerListingDetailRecord> {
    await tx.listing.update({ where: { id: listingId }, data: fields });
    if (photoUrls) await this.replacePhotos(listingId, toPhotoRecords(photoUrls), tx);
    return tx.listing.findUniqueOrThrow({
      where: { id: listingId },
      select: sellerListingDetailSelect,
    });
  }

  setStatus(
    listingId: string,
    status: ListingStatus,
    tx: Transaction,
  ): Promise<SellerListingDetailRecord> {
    return tx.listing.update({
      where: { id: listingId },
      data: { status },
      select: sellerListingDetailSelect,
    });
  }

  async softDelete(listingId: string, tx: Transaction): Promise<void> {
    const deleted = softDeleteData();
    await tx.listingPhoto.updateMany({ where: { listingId, ...notDeleted }, data: deleted });
    await tx.listing.update({ where: { id: listingId }, data: deleted });
  }

  private async replacePhotos(
    listingId: string,
    photos: ListingPhotoRecord[],
    tx: Transaction,
  ): Promise<void> {
    const current = await tx.listingPhoto.findMany({
      where: { listingId, ...notDeleted },
      select: { id: true, url: true, sortOrder: true },
    });
    const replaced = current.filter((photo) => !photos.some(isSamePhoto(photo)));
    const added = photos.filter((photo) => !current.some(isSamePhoto(photo)));
    await tx.listingPhoto.updateMany({
      where: { id: { in: replaced.map(({ id }) => id) } },
      data: softDeleteData(),
    });
    await tx.listingPhoto.createMany({ data: added.map((photo) => ({ ...photo, listingId })) });
  }
}
