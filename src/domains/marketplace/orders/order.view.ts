import type { OrderStatus } from '@/generated/prisma/enums';

import type { OrderRecord } from './orders.repository';

export interface OrderResult {
  id: string;
  code: number;
  status: OrderStatus;
  cardName: string;
  totalAmount: string;
  cancelReason: string | null;
  listingId: string;
}

export function toOrderResult({ listing, totalAmount, ...order }: OrderRecord): OrderResult {
  return { ...order, cardName: listing.card.name, totalAmount: totalAmount.toFixed(2) };
}
