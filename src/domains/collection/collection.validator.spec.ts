import { describe, expect, it } from 'vitest';

import {
  collectionAlbumParamsSchema,
  listCollectionAlbumsQuerySchema,
  listCollectionCardsQuerySchema,
  sharedAlbumCardsParamsSchema,
  sharedAlbumCardsQuerySchema,
  sharedCollectionParamsSchema,
  updateCollectionPrivacySchema,
} from './collection.validator';

const parse = (query: Record<string, string>) => listCollectionCardsQuerySchema.safeParse(query);

describe('listCollectionCardsQuerySchema', () => {
  it('L6: sem filtros, todas as abas e 8 por página', () => {
    expect(parse({}).data).toEqual({ page: 1, pageSize: 8 });
  });

  it('R8: aceita a aba, a busca sem espaços nas pontas e a categoria', () => {
    const categoryId = '0190a000-0000-7002-8418-03954948a887';

    expect(parse({ status: 'DUPLICATE', q: '  pika ', categoryId, page: '2' }).data).toEqual({
      page: 2,
      pageSize: 8,
      status: 'DUPLICATE',
      q: 'pika',
      categoryId,
    });
  });

  it('R8: busca vazia vale como sem busca', () => {
    expect(parse({ q: '   ' }).data?.q).toBeUndefined();
  });

  it.each([
    [{ status: 'VENDIDA' }, 'Escolha possuo, faltante ou repetida.'],
    [{ categoryId: 'pokemon' }, 'Informe uma categoria válida.'],
    [{ q: 'x'.repeat(161) }, 'Busque com até 160 caracteres.'],
  ])('VALIDATION_ERROR: rejeita %o', (query, message) => {
    expect(parse(query).error?.issues[0]?.message).toBe(message);
  });

  it('VALIDATION_ERROR: no máximo 48 cartas por página', () => {
    expect(parse({ pageSize: '48' }).success).toBe(true);
    expect(parse({ pageSize: '49' }).success).toBe(false);
  });
});

describe('listCollectionAlbumsQuerySchema', () => {
  const parseAlbums = (query: Record<string, string>) =>
    listCollectionAlbumsQuerySchema.safeParse(query);

  it('CCD008 L10: sem ordem, abre pelos mais recentes', () => {
    expect(parseAlbums({}).data).toEqual({ sort: 'recent' });
  });

  it('CCD008 R12: aceita maior progresso e nome', () => {
    expect([parseAlbums({ sort: 'progress' }).data, parseAlbums({ sort: 'name' }).data]).toEqual([
      { sort: 'progress' },
      { sort: 'name' },
    ]);
  });

  it('CCD008 R12: recusa outra ordem com a mensagem em pt-BR', () => {
    const result = parseAlbums({ sort: 'value' });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(
      'Ordene por mais recentes, maior progresso ou nome.',
    );
  });
});

describe('updateCollectionPrivacySchema', () => {
  it('R8: aceita ligar e desligar a coleção pública', () => {
    expect(updateCollectionPrivacySchema.parse({ isPublic: true })).toEqual({ isPublic: true });
    expect(updateCollectionPrivacySchema.parse({ isPublic: false })).toEqual({ isPublic: false });
  });

  it.each([{}, { isPublic: 'sim' }])('VALIDATION_ERROR: recusa %o', (body) => {
    expect(updateCollectionPrivacySchema.safeParse(body).error?.issues[0]?.message).toBe(
      'Informe se a coleção é pública.',
    );
  });
});

describe('sharedCollectionParamsSchema', () => {
  it('R9: normaliza o nome de usuário como no cadastro', () => {
    expect(sharedCollectionParamsSchema.parse({ username: ' @Ana.Colecionadora ' })).toEqual({
      username: 'ana.colecionadora',
    });
  });
});

describe('sharedAlbumCardsParamsSchema e sharedAlbumCardsQuerySchema', () => {
  const albumId = '0190a000-0000-7002-8418-03954948a887';

  it('R9: aceita o álbum e pagina 24 cartas por padrão', () => {
    expect(sharedAlbumCardsParamsSchema.parse({ username: 'ana', albumId })).toEqual({
      username: 'ana',
      albumId,
    });
    expect(sharedAlbumCardsQuerySchema.parse({})).toEqual({ page: 1, pageSize: 24 });
  });

  it('VALIDATION_ERROR: recusa o álbum que não é uuid e mais de 48 por página', () => {
    expect(
      sharedAlbumCardsParamsSchema.safeParse({ username: 'ana', albumId: 'copa' }).error?.issues[0]
        ?.message,
    ).toBe('Informe um álbum válido.');
    expect(sharedAlbumCardsQuerySchema.safeParse({ pageSize: '49' }).success).toBe(false);
  });
});

describe('collectionAlbumParamsSchema (CCD011)', () => {
  it('R1: aceita o id do álbum em uuid', () => {
    const albumId = '0190a000-0000-7002-8418-03954948a887';

    expect(collectionAlbumParamsSchema.parse({ albumId })).toEqual({ albumId });
  });

  it('R1: recusa o id que não é uuid', () => {
    const result = collectionAlbumParamsSchema.safeParse({ albumId: 'copa' });

    expect(result.error?.issues[0]?.message).toBe('Informe um álbum válido.');
  });
});
