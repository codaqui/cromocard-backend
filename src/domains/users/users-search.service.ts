import { UserRole } from '@/generated/prisma/enums';
import { buildPaginationMeta, type Paginated } from '@/shared/utils/pagination';

import type {
  UserSearchCriteria,
  UserSearchRecord,
  UsersSearchRepository,
} from './users-search.repository';

export interface UserSearchResult {
  id: string;
  username: string | null;
  avatarUrl: string | null;
  salesCount: number | null;
}

function toUserSearchResult({ id, username, role, profile, _count }: UserSearchRecord) {
  return {
    id,
    username,
    avatarUrl: profile?.deletedAt ? null : (profile?.avatarUrl ?? null),
    salesCount: role === UserRole.SELLER ? _count.sales : null,
  };
}

export class UsersSearchService {
  constructor(private readonly repository: UsersSearchRepository) {}

  async search(criteria: UserSearchCriteria): Promise<Paginated<UserSearchResult>> {
    const { items, total } = await this.repository.findPage(criteria);
    return { items: items.map(toUserSearchResult), meta: buildPaginationMeta(criteria, total) };
  }
}
