import { describe, expect, it } from 'vitest';

import { Prisma } from '@/generated/prisma/client';
import { ListingStatus } from '@/generated/prisma/enums';
import type { Transaction } from '@/lib/transaction';

import type {
  ListingPurchaseRepository,
  PurchaseListingRecord,
} from './listing-purchase.repository';
import { ListingPurchaseService } from './listing-purchase.service';

const tx = {} as Transaction;

const record = (overrides: Partial<PurchaseListingRecord> = {}): PurchaseListingRecord => ({
  id: 'listing',
  sellerId: 'seller',
  status: ListingStatus.ACTIVE,
  availableQuantity: 1,
  price: new Prisma.Decimal('1750'),
  card: { id: 'card', name: 'Lionel Messi', number: '10', frontImageUrl: null, album: null },
  condition: { name: 'Bom' },
  seller: { id: 'seller', username: 'tiago', addresses: [] },
  ...overrides,
});

function serviceWith(found: PurchaseListingRecord | null, stock = 1) {
  let quantity = stock;
  const repository: ListingPurchaseRepository = {
    findForPurchase: () => Promise.resolve(found),
    reserve: () => {
      if (quantity === 0) return Promise.resolve(false);
      quantity -= 1;
      return Promise.resolve(true);
    },
    release: () => {
      quantity += 1;
      return Promise.resolve();
    },
  };
  return { service: new ListingPurchaseService(repository), stock: () => quantity };
}

describe('ListingPurchaseService', () => {
  it('R2: devolve o anúncio comprável', async () => {
    const { service } = serviceWith(record());

    await expect(service.findPurchasable('listing', 'buyer')).resolves.toMatchObject({
      id: 'listing',
    });
  });

  it('CA8: anúncio que não está visível responde LISTING_NOT_FOUND', async () => {
    await expect(
      serviceWith(null).service.findPurchasable('listing', 'buyer'),
    ).rejects.toMatchObject({
      code: 'LISTING_NOT_FOUND',
    });
  });

  it('CA8: o próprio anúncio responde OWN_LISTING', async () => {
    await expect(
      serviceWith(record()).service.findPurchasable('listing', 'seller'),
    ).rejects.toMatchObject({
      code: 'OWN_LISTING',
    });
  });

  it('CA9: reserva a última unidade uma vez só; a segunda recebe LISTING_UNAVAILABLE', async () => {
    const { service, stock } = serviceWith(record());

    await service.reserve(tx, 'listing');

    await expect(service.reserve(tx, 'listing')).rejects.toMatchObject({
      statusCode: 422,
      code: 'LISTING_UNAVAILABLE',
    });
    expect(stock()).toBe(0);
  });

  it('CA11: devolver soma a unidade ao estoque', async () => {
    const { service, stock } = serviceWith(record(), 0);

    await service.release(tx, 'listing');

    expect(stock()).toBe(1);
  });
});
