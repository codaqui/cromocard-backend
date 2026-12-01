import { buildPaginationMeta, type PaginationMeta, toSkipTake } from '@/shared/utils/pagination';

import {
  type OrderDetail,
  type OrderListItem,
  type StatusCounts,
  toOrderDetail,
  toOrderListItem,
  toStatusCounts,
} from './buyer-order.view';
import type { BuyerOrdersRepository } from './buyer-orders.repository';
import { releaseOf } from './order-release';
import { OrderNotFoundError } from './orders.errors';
import type { ListOrdersQuery } from './orders.validator';

export interface BuyerOrdersDeps {
  repository: BuyerOrdersRepository;
  releaseDays: number;
}

export interface BuyerOrdersMeta extends PaginationMeta {
  counts: StatusCounts;
}

export interface BuyerOrdersList {
  items: OrderListItem[];
  meta: BuyerOrdersMeta;
}

export class BuyerOrdersService {
  constructor(private readonly deps: BuyerOrdersDeps) {}

  async list(buyerId: string, query: ListOrdersQuery): Promise<BuyerOrdersList> {
    const { status } = query;
    const [records, rows] = await Promise.all([
      this.deps.repository.list({ buyerId, status, ...toSkipTake(query) }),
      this.deps.repository.countByStatus(buyerId),
    ]);
    const counts = toStatusCounts(rows);
    const meta = buildPaginationMeta(query, counts[status ?? 'ALL']);
    return { items: records.map(toOrderListItem), meta: { ...meta, counts } };
  }

  async findDetail(id: string, buyerId: string): Promise<OrderDetail> {
    const order = await this.deps.repository.findDetail(id, buyerId);
    if (!order) throw new OrderNotFoundError();
    return toOrderDetail(order, releaseOf(order, this.deps.releaseDays));
  }
}
