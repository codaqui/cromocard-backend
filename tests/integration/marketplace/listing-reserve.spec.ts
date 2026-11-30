import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaListingPurchaseRepository } from '@/domains/marketplace/listings/listing-purchase.repository';
import { prisma } from '@/lib/prisma';

import { MarketplaceFixtures } from './marketplace-fixtures';

const repository = new PrismaListingPurchaseRepository(prisma);
const fixtures = new MarketplaceFixtures(`reserva-${crypto.randomUUID().slice(0, 8)}`);
let listingId: string;

beforeAll(async () => {
  await fixtures.setup();
  const seller = await fixtures.createUser('tiago', 'SELLER');
  listingId = await fixtures.createListing(seller, { availableQuantity: 1 });
});

afterAll(() => fixtures.cleanup());

describe('reserva da última unidade (ADR-077, item 1)', () => {
  it('CA9: duas transações ao mesmo tempo: só uma reserva, e a quantidade não fica negativa', async () => {
    const results = await Promise.all(
      Array.from({ length: 2 }, () =>
        prisma.$transaction((tx) => repository.reserve(tx, listingId)),
      ),
    );

    const listing = await prisma.listing.findUniqueOrThrow({ where: { id: listingId } });
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(listing.availableQuantity).toBe(0);
  });
});
