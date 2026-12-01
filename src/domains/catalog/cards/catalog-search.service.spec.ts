import { describe, expect, it } from 'vitest';

import type { CategorySubtreeReader } from '@/domains/catalog/category-roots.service';

import type { CatalogCard, CatalogSearchFilter } from './catalog-search.repository';
import { CatalogSearchService } from './catalog-search.service';

const MESSI: CatalogCard = {
  id: 'messi',
  name: 'Lionel Messi',
  number: '10',
  frontImageUrl: null,
  album: { id: 'copa-2026', title: 'Copa do Mundo 2026' },
  rarity: { id: 'lendaria', name: 'Lendária' },
};

function setup() {
  const filters: CatalogSearchFilter[] = [];
  const repository = {
    findPage: (filter: CatalogSearchFilter) => {
      filters.push(filter);
      return Promise.resolve({ items: [MESSI], total: 9 });
    },
  };
  const categories: CategorySubtreeReader = {
    subtreeOf: (rootId) => Promise.resolve([rootId, 'selecoes']),
  };
  return { service: new CatalogSearchService(repository, categories), filters };
}

describe('CatalogSearchService.search', () => {
  it('CA1: devolve as cartas com a paginação de 8 em 8', async () => {
    const { service } = setup();

    const result = await service.search({ q: 'lionel', page: 1, pageSize: 8 });

    expect(result.items).toEqual([MESSI]);
    expect(result.meta).toEqual({ page: 1, pageSize: 8, total: 9, totalPages: 2 });
  });

  it('CA4: a categoria raiz vira a subárvore com as subcategorias', async () => {
    const { service, filters } = setup();

    await service.search({ categoryId: 'futebol', rarityId: 'lendaria', page: 1, pageSize: 8 });

    expect(filters).toEqual([
      { rarityId: 'lendaria', page: 1, pageSize: 8, categoryIds: ['futebol', 'selecoes'] },
    ]);
  });

  it('sem categoria, repassa os filtros como vieram', async () => {
    const { service, filters } = setup();

    await service.search({ albumId: 'copa-2026', page: 2, pageSize: 8 });

    expect(filters).toEqual([{ albumId: 'copa-2026', page: 2, pageSize: 8 }]);
  });
});
