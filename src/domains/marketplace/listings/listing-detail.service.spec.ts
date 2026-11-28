import { describe, expect, it } from 'vitest';

import { Prisma } from '@/generated/prisma/client';
import { ListingStatus } from '@/generated/prisma/enums';

import type { ListingDetailRecord, ListingDetailRepository } from './listing-detail.repository';
import { ListingDetailService } from './listing-detail.service';

const LISTING_ID = '0199a000-0000-7000-8000-000000000020';

function record(overrides: Partial<ListingDetailRecord> = {}): ListingDetailRecord {
  return {
    id: LISTING_ID,
    price: new Prisma.Decimal('1750'),
    availableQuantity: 1,
    status: ListingStatus.ACTIVE,
    card: {
      id: 'card',
      name: 'Lionel Messi',
      number: '10',
      frontImageUrl: null,
      album: { title: 'Copa do Mundo 2026' },
      category: { name: 'Seleções' },
      rarity: { name: 'Lendária' },
      language: null,
    },
    condition: { name: 'Bom' },
    seller: {
      id: 'seller',
      username: 'tiago_trocas',
      addresses: [{ city: 'São Paulo', state: 'SP' }],
    },
    ...overrides,
  };
}

const serviceWith = (found: ListingDetailRecord | null) => {
  const repository: ListingDetailRepository = { findVisible: () => Promise.resolve(found) };
  return new ListingDetailService(repository);
};

describe('ListingDetailService', () => {
  it('CA29: devolve o preço em string decimal e a cidade do vendedor', async () => {
    const detail = await serviceWith(record()).getDetail(LISTING_ID);

    expect(detail).toMatchObject({
      price: '1750.00',
      availability: 'AVAILABLE',
      seller: { username: 'tiago_trocas', location: { city: 'São Paulo', state: 'SP' } },
    });
    expect(detail).not.toHaveProperty('status');
  });

  it.each([
    ['pausado', { status: ListingStatus.PAUSED }],
    ['encerrado', { status: ListingStatus.CLOSED }],
    ['esgotado', { availableQuantity: 0 }],
  ])('CA7: o anúncio %s fica indisponível', async (_name, overrides) => {
    const detail = await serviceWith(record(overrides)).getDetail(LISTING_ID);

    expect(detail.availability).toBe('UNAVAILABLE');
  });

  it('CA8: anúncio que não está visível responde LISTING_NOT_FOUND', async () => {
    await expect(serviceWith(null).getDetail(LISTING_ID)).rejects.toMatchObject({
      statusCode: 404,
      code: 'LISTING_NOT_FOUND',
    });
  });
});
