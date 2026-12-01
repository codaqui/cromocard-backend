import type { GroupAccessType } from '@/generated/prisma/enums';
import { buildPaginationMeta, type Paginated } from '@/shared/utils/pagination';

import type {
  GroupSearchCriteria,
  GroupSearchRecord,
  GroupsSearchRepository,
} from './groups-search.repository';

export interface GroupSearchResult {
  id: string;
  name: string;
  membersCount: number;
  accessType: GroupAccessType;
}

const toGroupSearchResult = ({ id, name, accessType, _count }: GroupSearchRecord) => ({
  id,
  name,
  accessType,
  membersCount: _count.members,
});

export class GroupsSearchService {
  constructor(private readonly repository: GroupsSearchRepository) {}

  async search(criteria: GroupSearchCriteria): Promise<Paginated<GroupSearchResult>> {
    const { items, total } = await this.repository.findPage(criteria);
    return { items: items.map(toGroupSearchResult), meta: buildPaginationMeta(criteria, total) };
  }
}
