import { describe, expect, it } from 'vitest';

import type { UserSearchRecord, UsersSearchRepository } from './users-search.repository';
import { UsersSearchService } from './users-search.service';

function user(overrides: Partial<UserSearchRecord> = {}): UserSearchRecord {
  return {
    id: 'user-1',
    username: 'charizard_king',
    role: 'SELLER',
    profile: { avatarUrl: 'https://cdn/avatar.png', deletedAt: null },
    _count: { sales: 312 },
    ...overrides,
  };
}

const serviceWith = (items: UserSearchRecord[], total = items.length) => {
  const calls: unknown[] = [];
  const repository: UsersSearchRepository = {
    findPage: (criteria) => {
      calls.push(criteria);
      return Promise.resolve({ items, total });
    },
  };
  return { service: new UsersSearchService(repository), calls };
};

describe('UsersSearchService.search', () => {
  it('R9: o vendedor vem com as vendas concluídas e o avatar', async () => {
    const { service } = serviceWith([user()], 36);

    const result = await service.search({ q: 'char', page: 1, pageSize: 2 });

    expect(result.items).toEqual([
      {
        id: 'user-1',
        username: 'charizard_king',
        avatarUrl: 'https://cdn/avatar.png',
        salesCount: 312,
      },
    ]);
    expect(result.meta).toEqual({ page: 1, pageSize: 2, total: 36, totalPages: 18 });
  });

  it('L3: o colecionador vem sem "<n> vendas"', async () => {
    const { service } = serviceWith([user({ role: 'CUSTOMER', _count: { sales: 0 } })]);

    const [collector] = (await service.search({ q: 'char', page: 1, pageSize: 8 })).items;

    expect(collector?.salesCount).toBeNull();
  });

  it('sem perfil, ou com o perfil excluído, mostra as iniciais (avatar nulo)', async () => {
    const { service } = serviceWith([
      user({ profile: null }),
      user({ id: 'user-2', profile: { avatarUrl: 'https://cdn/x.png', deletedAt: new Date() } }),
    ]);

    const { items } = await service.search({ q: 'char', page: 1, pageSize: 8 });

    expect(items.map(({ avatarUrl }) => avatarUrl)).toEqual([null, null]);
  });

  it('repassa o termo e a página ao repository', async () => {
    const { service, calls } = serviceWith([]);

    await service.search({ q: 'ana', page: 3, pageSize: 8 });

    expect(calls).toEqual([{ q: 'ana', page: 3, pageSize: 8 }]);
  });
});
