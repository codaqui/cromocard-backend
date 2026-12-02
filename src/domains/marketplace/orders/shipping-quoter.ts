import type { Prisma } from '@/generated/prisma/client';
import type { ShippingQuoteProvider } from '@/providers/shipping/shipping.provider';

import { centsToDecimal, decimalToCents } from './money';
import { NoShippingAvailableError, SellerWithoutAddressError } from './orders.errors';
import { SINGLE_CARD_PACKAGE } from './orders.package';

export interface QuotableListing {
  price: Prisma.Decimal;
  seller: { addresses: { zipCode: string }[] };
}

export interface ShippingQuote {
  serviceId: string;
  carrier: string;
  service: string;
  price: Prisma.Decimal;
  deliveryDays: number;
}

export class ShippingQuoter {
  constructor(private readonly provider: ShippingQuoteProvider) {}

  async quote(listing: QuotableListing, toZipCode: string): Promise<ShippingQuote[]> {
    const origin = listing.seller.addresses[0];
    if (!origin) throw new SellerWithoutAddressError();
    const options = await this.provider.quote({
      fromZipCode: origin.zipCode,
      toZipCode,
      package: SINGLE_CARD_PACKAGE,
      declaredValueInCents: decimalToCents(listing.price),
    });
    if (options.length === 0) throw new NoShippingAvailableError();
    return options.map(({ priceInCents, ...option }) => ({
      ...option,
      price: centsToDecimal(priceInCents),
    }));
  }

  async find(
    listing: QuotableListing,
    toZipCode: string,
    serviceId: string,
  ): Promise<ShippingQuote> {
    const chosen = (await this.quote(listing, toZipCode)).find(
      (option) => option.serviceId === serviceId,
    );
    if (!chosen) throw new NoShippingAvailableError();
    return chosen;
  }
}
