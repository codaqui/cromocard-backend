import { describe, expect, it } from 'vitest';

import { ListingStatus } from '@/generated/prisma/enums';

import { assertPurchasable } from './listing-availability';

const listing = { status: ListingStatus.ACTIVE, availableQuantity: 1, sellerId: 'seller' };

describe('assertPurchasable', () => {
  it('R2: deixa comprar o anúncio ativo, com estoque, de outra pessoa', () => {
    expect(() => {
      assertPurchasable(listing, 'buyer');
    }).not.toThrow();
  });

  it('CA8: recusa o próprio anúncio com OWN_LISTING, mesmo esgotado', () => {
    expect(() => {
      assertPurchasable({ ...listing, availableQuantity: 0 }, 'seller');
    }).toThrow(expect.objectContaining({ statusCode: 422, code: 'OWN_LISTING' }));
  });

  it.each([
    ['pausado', { status: ListingStatus.PAUSED }],
    ['esgotado', { availableQuantity: 0 }],
  ])('CA8: recusa o anúncio %s com LISTING_UNAVAILABLE', (_name, overrides) => {
    expect(() => {
      assertPurchasable({ ...listing, ...overrides }, 'buyer');
    }).toThrow(expect.objectContaining({ statusCode: 422, code: 'LISTING_UNAVAILABLE' }));
  });
});
