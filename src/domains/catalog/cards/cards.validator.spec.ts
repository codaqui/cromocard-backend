import { describe, expect, it } from 'vitest';

import { searchCatalogQuerySchema } from './cards.validator';

const ALBUM = '0199a000-0000-7000-8000-000000002026';

describe('searchCatalogQuerySchema', () => {
  it('L6: o termo é opcional e os filtros se somam, com 8 cartas por página', () => {
    expect(searchCatalogQuerySchema.parse({ albumId: ALBUM })).toEqual({
      albumId: ALBUM,
      page: 1,
      pageSize: 8,
    });
    expect(searchCatalogQuerySchema.parse({ q: ' lionel ' }).q).toBe('lionel');
  });

  it('R13: recusa termo de 1 caractere ou de mais de 100 e filtro que não é uuid', () => {
    for (const query of [{ q: 'l' }, { q: 'l'.repeat(101) }, { rarityId: 'lendaria' }]) {
      expect(searchCatalogQuerySchema.safeParse(query).success).toBe(false);
    }
  });
});
