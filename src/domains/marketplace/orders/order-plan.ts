import type { PurchaseListing } from '@/domains/marketplace/listings/listing-purchase.service';
import type { CheckoutLineItem } from '@/providers/payment/payment.provider';

import { decimalToCents } from './money';
import type { NewOrder } from './orders.repository';
import type { ShippingQuote } from './shipping-quoter';

export interface OrderPlan {
  buyerId: string;
  cpf: string | null;
  listing: PurchaseListing;
  addressId: string;
  shipping: ShippingQuote;
}

export const shippingNameOf = ({ carrier, service }: ShippingQuote) => `${carrier} ${service}`;

export function newOrderOf({ buyerId, listing, addressId, shipping }: OrderPlan): NewOrder {
  return {
    listingId: listing.id,
    buyerId,
    sellerId: listing.sellerId,
    shippingAddressId: addressId,
    itemsAmount: listing.price,
    shippingAmount: shipping.price,
    totalAmount: listing.price.plus(shipping.price),
    shippingMethod: shippingNameOf(shipping),
    shippingService: shipping.serviceId,
  };
}

export function lineItemsOf({ listing, shipping }: OrderPlan): CheckoutLineItem[] {
  return [
    { name: listing.card.name, amountInCents: decimalToCents(listing.price), quantity: 1 },
    {
      name: `Frete ${shippingNameOf(shipping)}`,
      amountInCents: decimalToCents(shipping.price),
      quantity: 1,
    },
  ];
}
