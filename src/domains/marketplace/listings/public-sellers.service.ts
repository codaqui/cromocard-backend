import { buildPaginationMeta, type PaginationMeta } from '@/shared/utils/pagination';

import type { PublicSellerRecord, PublicSellersRepository } from './public-sellers.repository';
import type { SearchSellersQuery } from './public-sellers.validator';
import { locationOf, type SellerLocation } from './seller-location';

export interface PublicSeller {
  id: string;
  username: string | null;
  avatarUrl: string | null;
  location: SellerLocation | null;
  activeListingsCount: number;
}

function toPublicSeller(record: PublicSellerRecord): PublicSeller {
  return {
    id: record.id,
    username: record.username,
    avatarUrl: record.profile?.avatarUrl ?? null,
    location: locationOf(record.addresses),
    activeListingsCount: record._count.listings,
  };
}

export class PublicSellersService {
  constructor(private readonly repository: PublicSellersRepository) {}

  async search(
    query: SearchSellersQuery,
  ): Promise<{ items: PublicSeller[]; meta: PaginationMeta }> {
    const { items, total } = await this.repository.search(query);
    return { items: items.map(toPublicSeller), meta: buildPaginationMeta(query, total) };
  }
}
