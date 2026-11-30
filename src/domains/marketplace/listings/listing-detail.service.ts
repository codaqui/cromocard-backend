import { ListingNotFoundError } from './listing-detail.errors';
import type { ListingDetailRepository } from './listing-detail.repository';
import { type ListingDetail, toListingDetail } from './listing-detail.view';

export class ListingDetailService {
  constructor(private readonly repository: ListingDetailRepository) {}

  async getDetail(id: string): Promise<ListingDetail> {
    const record = await this.repository.findVisible(id);
    if (!record) throw new ListingNotFoundError();
    return toListingDetail(record);
  }
}
