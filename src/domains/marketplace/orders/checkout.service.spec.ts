import { describe, expect, it } from 'vitest';

import { Prisma } from '@/generated/prisma/client';
import { ListingStatus, UserStatus } from '@/generated/prisma/enums';
import { ListingNotFoundError } from '@/domains/marketplace/listings/listing-detail.errors';
import type { PurchaseListing } from '@/domains/marketplace/listings/listing-purchase.service';
import type { Address } from '@/domains/users/addresses/addresses.service';
import { AddressNotFoundError } from '@/domains/users/addresses/addresses.errors';
import { FakeShippingProvider } from '@/providers/shipping/fake.shipping-provider';

import { BuyerGuard } from './buyer-guard';
import type { Buyer } from './buyers.repository';
import { CheckoutService } from './checkout.service';
import { ShippingQuoter } from './shipping-quoter';

const address = (id: string, zipCode: string, isPrimary = false): Address => ({
  id,
  label: id,
  zipCode,
  street: 'Av. Paulista',
  number: '1800',
  complement: null,
  neighborhood: 'Bela Vista',
  city: 'São Paulo',
  state: 'SP',
  isPrimary,
});

const messi: PurchaseListing = {
  id: 'listing',
  sellerId: 'seller',
  status: ListingStatus.ACTIVE,
  availableQuantity: 1,
  price: new Prisma.Decimal('1750'),
  card: {
    id: 'card',
    name: 'Lionel Messi',
    number: '10',
    frontImageUrl: null,
    album: { title: 'Copa do Mundo 2026' },
  },
  condition: { name: 'Bom' },
  seller: {
    id: 'seller',
    username: 'tiago_trocas',
    addresses: [{ zipCode: '04538-132', city: 'São Paulo', state: 'SP' }],
  },
};

interface Setup {
  cpf?: string | null;
  addresses?: Address[];
  listing?: PurchaseListing | null;
}

function checkoutWith({ cpf = null, addresses = [], listing = messi }: Setup = {}) {
  const buyer: Buyer = { id: 'buyer', status: UserStatus.ACTIVE, cpf, deletedAt: null };
  return new CheckoutService({
    buyers: new BuyerGuard({ findById: () => Promise.resolve(buyer) }),
    listings: {
      findPurchasable: () =>
        listing ? Promise.resolve(listing) : Promise.reject(new ListingNotFoundError()),
    },
    addresses: {
      list: () => Promise.resolve(addresses),
      findOwned: (_userId, id) => {
        const found = addresses.find((candidate) => candidate.id === id);
        return found ? Promise.resolve(found) : Promise.reject(new AddressNotFoundError());
      },
    },
    quoter: new ShippingQuoter(new FakeShippingProvider()),
  });
}

describe('CheckoutService.getCheckout', () => {
  it('CA1: traz a carta, a condição, o vendedor com a cidade e os endereços, com o principal escolhido', async () => {
    const addresses = [address('casa', '01310-200', true), address('studio', '13010-000')];

    const checkout = await checkoutWith({ addresses }).getCheckout('listing', 'buyer');

    expect(checkout.listing).toEqual({
      id: 'listing',
      price: '1750.00',
      card: {
        id: 'card',
        name: 'Lionel Messi',
        number: '10',
        frontImageUrl: null,
        albumTitle: 'Copa do Mundo 2026',
      },
      condition: { name: 'Bom' },
      seller: {
        id: 'seller',
        username: 'tiago_trocas',
        location: { city: 'São Paulo', state: 'SP' },
      },
    });
    expect(checkout.addresses.map(({ id }) => id)).toEqual(['casa', 'studio']);
    expect(checkout.defaultAddressId).toBe('casa');
  });

  it('CA26: vendedor sem endereço principal ainda abre o checkout, sem a cidade', async () => {
    const listing = { ...messi, seller: { ...messi.seller, addresses: [] } };

    const checkout = await checkoutWith({ listing }).getCheckout('listing', 'buyer');

    expect(checkout.listing.seller).toEqual({
      id: 'seller',
      username: 'tiago_trocas',
      location: null,
    });
  });

  it('CA5: pede o CPF só quando o cadastro não tem', async () => {
    const withoutCpf = await checkoutWith().getCheckout('listing', 'buyer');
    const withCpf = await checkoutWith({ cpf: '94670928244' }).getCheckout('listing', 'buyer');

    expect([withoutCpf.cpfRequired, withCpf.cpfRequired]).toEqual([true, false]);
  });

  it('R6: sem endereço cadastrado, nenhum vem escolhido', async () => {
    const checkout = await checkoutWith().getCheckout('listing', 'buyer');

    expect(checkout.defaultAddressId).toBeNull();
  });

  it('CA8: anúncio que não pode ser comprado não abre o checkout', async () => {
    await expect(
      checkoutWith({ listing: null }).getCheckout('listing', 'buyer'),
    ).rejects.toMatchObject({
      code: 'LISTING_NOT_FOUND',
    });
  });
});

describe('CheckoutService.quote', () => {
  const addresses = [address('casa', '01310-200', true), address('sitio', '69900-000')];

  it('CA1: devolve as opções de Correios e Jadlog com o preço em string decimal e o prazo', async () => {
    const options = await checkoutWith({ addresses }).quote({
      listingId: 'listing',
      buyerId: 'buyer',
      addressId: 'casa',
    });

    expect(options[2]).toEqual({
      serviceId: '2',
      carrier: 'Correios',
      service: 'SEDEX',
      price: '38.40',
      deliveryDays: 2,
    });
  });

  it('CA10: endereço sem frete responde NO_SHIPPING_AVAILABLE', async () => {
    await expect(
      checkoutWith({ addresses }).quote({
        listingId: 'listing',
        buyerId: 'buyer',
        addressId: 'sitio',
      }),
    ).rejects.toMatchObject({ code: 'NO_SHIPPING_AVAILABLE' });
  });

  it('R26: endereço que não é do comprador responde ADDRESS_NOT_FOUND', async () => {
    await expect(
      checkoutWith({ addresses }).quote({
        listingId: 'listing',
        buyerId: 'buyer',
        addressId: 'de-outro',
      }),
    ).rejects.toMatchObject({ statusCode: 404, code: 'ADDRESS_NOT_FOUND' });
  });
});
