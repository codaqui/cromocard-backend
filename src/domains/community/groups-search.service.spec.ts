import { describe, expect, it } from 'vitest';

import type { GroupsSearchRepository } from './groups-search.repository';
import { GroupsSearchService } from './groups-search.service';

describe('GroupsSearchService.search', () => {
  it('R10: devolve nome, membros e tipo de acesso, com a paginação', async () => {
    const repository: GroupsSearchRepository = {
      findPage: () =>
        Promise.resolve({
          items: [
            { id: 'g1', name: 'Clube do Charizard', accessType: 'OPEN', _count: { members: 1120 } },
          ],
          total: 12,
        }),
    };

    const result = await new GroupsSearchService(repository).search({
      q: 'char',
      page: 1,
      pageSize: 2,
    });

    expect(result.items).toEqual([
      { id: 'g1', name: 'Clube do Charizard', accessType: 'OPEN', membersCount: 1120 },
    ]);
    expect(result.meta.total).toBe(12);
  });
});
