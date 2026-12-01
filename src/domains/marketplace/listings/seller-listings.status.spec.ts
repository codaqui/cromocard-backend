import { describe, expect, it } from 'vitest';

import { ListingStatus } from '@/generated/prisma/enums';

import { assertCanApply, canApply, type SellerListingAction } from './seller-listings.status';

const { ACTIVE, PAUSED, CLOSED } = ListingStatus;

describe('seller-listings.status', () => {
  it.each<[SellerListingAction, ListingStatus, boolean]>([
    ['EDIT', ACTIVE, true],
    ['EDIT', PAUSED, true],
    ['EDIT', CLOSED, false],
    ['DELETE', ACTIVE, true],
    ['DELETE', PAUSED, true],
    ['DELETE', CLOSED, false],
    ['PAUSE', ACTIVE, true],
    ['PAUSE', PAUSED, false],
    ['PAUSE', CLOSED, false],
    ['REACTIVATE', PAUSED, true],
    ['REACTIVATE', ACTIVE, false],
    ['REACTIVATE', CLOSED, false],
  ])('R15: %s com o anúncio %s é permitido? %s', (action, status, allowed) => {
    expect(canApply(action, status)).toBe(allowed);
  });

  it('CA10: pausar um anúncio pausado lança INVALID_LISTING_STATUS', () => {
    expect(() => assertCanApply('PAUSE', PAUSED)).toThrow(
      expect.objectContaining({ code: 'INVALID_LISTING_STATUS', statusCode: 422 }),
    );
  });

  it('CA10: reativar um anúncio ativo lança INVALID_LISTING_STATUS', () => {
    expect(() => assertCanApply('REACTIVATE', ACTIVE)).toThrow(
      expect.objectContaining({ code: 'INVALID_LISTING_STATUS' }),
    );
  });

  it('não lança quando a ação vale para o status', () => {
    expect(() => assertCanApply('EDIT', ACTIVE)).not.toThrow();
  });
});
