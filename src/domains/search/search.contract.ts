import type { Paginated } from '@/shared/utils/pagination';

import type { SearchPageQuery } from './search.validator';

export interface PublicSearchReader<T> {
  search(query: SearchPageQuery): Promise<Paginated<T>>;
}
