import { describe, expect, it } from 'vitest';

import { albumIdParamSchema, listAlbumCardsQuerySchema } from './collection-album-detail.validator';

const parse = (query: Record<string, string>) => listAlbumCardsQuerySchema.safeParse(query);

describe('listAlbumCardsQuerySchema', () => {
  it('R10: sem aba, todas as cartas, 24 por página a partir da primeira', () => {
    expect(parse({}).data).toEqual({ page: 1, pageSize: 24 });
  });

  it('R10: aceita a aba e a página seguinte', () => {
    expect(parse({ status: 'MISSING', page: '2' }).data).toEqual({
      page: 2,
      pageSize: 24,
      status: 'MISSING',
    });
  });

  it('VALIDATION_ERROR: recusa uma aba que não existe', () => {
    expect(parse({ status: 'VENDIDA' }).error?.issues[0]?.message).toBe(
      'Escolha possuo, faltante ou repetida.',
    );
  });

  it('VALIDATION_ERROR: no máximo 96 cartas por página', () => {
    expect(parse({ pageSize: '96' }).success).toBe(true);
    expect(parse({ pageSize: '97' }).success).toBe(false);
    expect(parse({ page: '0' }).success).toBe(false);
  });
});

describe('albumIdParamSchema', () => {
  it('R1: o álbum precisa ser um uuid', () => {
    expect(albumIdParamSchema.safeParse({ albumId: 'copa' }).error?.issues[0]?.message).toBe(
      'Informe um álbum válido.',
    );
    expect(
      albumIdParamSchema.safeParse({ albumId: '0190a000-0000-7002-8418-03954948a887' }).success,
    ).toBe(true);
  });
});
