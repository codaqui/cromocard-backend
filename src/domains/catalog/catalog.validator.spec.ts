import { describe, expect, it } from 'vitest';

import {
  bulkDeleteCardsSchema,
  catalogItemIdParamSchema,
  createAlbumSchema,
  createCardSchema,
  createCategorySchema,
  listAlbumsQuerySchema,
  listCardsQuerySchema,
  listCategoriesQuerySchema,
  updateAlbumSchema,
  updateCardSchema,
} from './catalog.validator';

const validCard = {
  name: 'Pikachu',
  frontImageUrl: 'http://localhost:3000/uploads/cards/a.png',
  categoryId: crypto.randomUUID(),
  rarityId: crypto.randomUUID(),
  languageId: crypto.randomUUID(),
};

function omit<T extends object>(source: T, ...keys: (keyof T)[]): Partial<T> {
  return Object.fromEntries(
    Object.entries(source).filter(([key]) => !keys.includes(key as keyof T)),
  ) as Partial<T>;
}

function failedFields(result: { error?: { issues: { path: PropertyKey[] }[] } }) {
  return result.error?.issues.map(({ path }) => path.join('.')) ?? [];
}

describe('createAlbumSchema', () => {
  it('R5: aceita álbum só com o título', () => {
    expect(createAlbumSchema.safeParse({ title: 'Copa 2026' }).success).toBe(true);
  });

  it('R5: recusa álbum sem título ou com título em branco', () => {
    expect(createAlbumSchema.safeParse({}).success).toBe(false);
    expect(createAlbumSchema.safeParse({ title: '   ' }).success).toBe(false);
  });

  it('R5: recusa título acima de 160 caracteres e editora acima de 120', () => {
    expect(createAlbumSchema.safeParse({ title: 'a'.repeat(161) }).success).toBe(false);
    expect(createAlbumSchema.safeParse({ title: 'Copa', publisher: 'a'.repeat(121) }).success).toBe(
      false,
    );
  });

  it('R5: recusa ano que não é inteiro, capa que não é URL e categoria que não é UUID', () => {
    expect(createAlbumSchema.safeParse({ title: 'Copa', year: 2026.5 }).success).toBe(false);
    expect(createAlbumSchema.safeParse({ title: 'Copa', coverUrl: 'capa.png' }).success).toBe(
      false,
    );
    expect(createAlbumSchema.safeParse({ title: 'Copa', categoryId: '123' }).success).toBe(false);
  });

  it('R5: aceita o status Ativo ou Inativo e recusa outro valor', () => {
    expect(createAlbumSchema.parse({ title: 'Copa', status: 'INACTIVE' }).status).toBe('INACTIVE');
    expect(createAlbumSchema.safeParse({ title: 'Copa', status: 'ARCHIVED' }).success).toBe(false);
  });

  it('R5: na edição aceita só os campos alterados e limpa um opcional com null', () => {
    expect(updateAlbumSchema.safeParse({ publisher: null }).success).toBe(true);
  });
});

describe('createCardSchema', () => {
  it('CA8: sem álbum e sem numeração, a carta com nome, franquia, raridade, idioma e frente é aceita', () => {
    expect(createCardSchema.safeParse(validCard).success).toBe(true);
  });

  it('CA8: recusa a carta sem raridade, apontando o campo rarityId', () => {
    const withoutRarity = omit(validCard, 'rarityId');

    expect(failedFields(createCardSchema.safeParse(withoutRarity))).toEqual(['rarityId']);
  });

  it('R6: recusa a carta sem franquia ou sem idioma', () => {
    const withoutBoth = omit(validCard, 'categoryId', 'languageId');

    expect(failedFields(createCardSchema.safeParse(withoutBoth))).toEqual([
      'categoryId',
      'languageId',
    ]);
  });

  it('CCD106 R2: a edição aceita esvaziar franquia, raridade e idioma, porque o rascunho pode ficar incompleto', () => {
    expect(updateCardSchema.safeParse({ categoryId: null, rarityId: null }).success).toBe(true);
    expect(updateCardSchema.safeParse({ languageId: null, albumId: null }).success).toBe(true);
  });

  it('CCD106 R2: o rascunho exige só o nome', () => {
    expect(createCardSchema.safeParse({ status: 'DRAFT', name: 'Charizard' }).success).toBe(true);
    expect(failedFields(createCardSchema.safeParse({ status: 'DRAFT', name: '' }))).toEqual([
      'name',
    ]);
  });

  it('CCD106 R8: aceita o ano de lançamento como inteiro positivo', () => {
    expect(createCardSchema.parse({ ...validCard, releaseYear: 1999 }).releaseYear).toBe(1999);
    expect(failedFields(createCardSchema.safeParse({ ...validCard, releaseYear: 0 }))).toEqual([
      'releaseYear',
    ]);
  });

  it('R6: recusa carta sem nome ou com nome acima de 160 caracteres', () => {
    expect(createCardSchema.safeParse({ ...validCard, name: '' }).success).toBe(false);
    expect(createCardSchema.safeParse({ ...validCard, name: 'a'.repeat(161) }).success).toBe(false);
  });

  it('R6: recusa carta sem a imagem da frente', () => {
    const withoutFront = omit(validCard, 'frontImageUrl');

    expect(createCardSchema.safeParse(withoutFront).success).toBe(false);
  });

  it('R6: recusa número acima de 20 caracteres e referências que não são UUID', () => {
    expect(createCardSchema.safeParse({ ...validCard, number: 'a'.repeat(21) }).success).toBe(
      false,
    );
    expect(createCardSchema.safeParse({ ...validCard, albumId: 'x' }).success).toBe(false);
    expect(createCardSchema.safeParse({ ...validCard, rarityId: 'x' }).success).toBe(false);
  });

  it('CCD106 R6: sem status a carta é publicada e responde com a mensagem do campo', () => {
    const result = createCardSchema.safeParse(omit(validCard, 'rarityId'));

    expect(result.error?.issues.map(({ path, message }) => [path[0], message])).toEqual([
      ['rarityId', 'Selecione a raridade.'],
    ]);
  });
});

describe('código e variantes da carta', () => {
  it('R8: aceita código até 30 caracteres, sem os espaços das pontas, e recusa acima disso', () => {
    expect(createCardSchema.parse({ ...validCard, code: ' CRD-POK-0004 ' }).code).toBe(
      'CRD-POK-0004',
    );
    expect(
      failedFields(createCardSchema.safeParse({ ...validCard, code: 'C'.repeat(31) })),
    ).toEqual(['code']);
  });

  it('R8: na edição limpa o código com null', () => {
    expect(updateCardSchema.parse({ code: null })).toEqual({ code: null });
  });

  it('R8: guarda as variantes separadas por vírgula, sem vazias nem repetidas', () => {
    const parsed = createCardSchema.parse({
      ...validCard,
      variants: ' Shadowless ,, Holofoil, shadowless , ',
    });

    expect(parsed.variants).toBe('Shadowless, Holofoil');
  });

  it('R8: variantes só com vírgulas e espaços viram null', () => {
    expect(createCardSchema.parse({ ...validCard, variants: ' , ' }).variants).toBeNull();
  });

  it('R8: recusa variantes acima de 120 caracteres depois de arrumadas', () => {
    const tooLong = Array.from({ length: 13 }, (_, index) => `Variante${index}`).join(',');

    expect(failedFields(createCardSchema.safeParse({ ...validCard, variants: tooLong }))).toEqual([
      'variants',
    ]);
  });
});

describe('filtro por ano e exclusão em lote', () => {
  it('R9: converte o ano da lista de cartas e recusa ano inválido', () => {
    expect(listCardsQuerySchema.parse({ year: '1999' }).year).toBe(1999);
    expect(listCardsQuerySchema.safeParse({ year: '0' }).success).toBe(false);
  });

  it('R10: aceita os ids com o motivo e tira os ids repetidos', () => {
    const id = crypto.randomUUID();

    expect(bulkDeleteCardsSchema.parse({ ids: [id, id], reason: ' Duplicadas ' })).toEqual({
      ids: [id],
      reason: 'Duplicadas',
    });
  });

  it('R10: recusa a lista vazia, id que não é UUID e o lote sem motivo', () => {
    expect(
      failedFields(bulkDeleteCardsSchema.safeParse({ ids: [], reason: 'Duplicadas' })),
    ).toEqual(['ids']);
    expect(
      failedFields(bulkDeleteCardsSchema.safeParse({ ids: ['x'], reason: 'Duplicadas' })),
    ).toEqual(['ids.0']);
    expect(failedFields(bulkDeleteCardsSchema.safeParse({ ids: [crypto.randomUUID()] }))).toEqual([
      'reason',
    ]);
  });

  it('R10: recusa mais de 100 cartas num lote', () => {
    const ids = Array.from({ length: 101 }, () => crypto.randomUUID());

    expect(failedFields(bulkDeleteCardsSchema.safeParse({ ids, reason: 'Duplicadas' }))).toEqual([
      'ids',
    ]);
  });
});

describe('createCategorySchema', () => {
  it('R15: aceita categoria só com o nome, sem tipo (L11)', () => {
    expect(createCategorySchema.safeParse({ name: 'Futebol' }).success).toBe(true);
    expect(createCategorySchema.parse({ name: 'Futebol', type: 'ALBUM' })).not.toHaveProperty(
      'type',
    );
  });

  it('R15: aceita a descrição opcional e recusa acima de 255 caracteres', () => {
    const category = { name: 'Futebol' };

    expect(createCategorySchema.parse({ ...category, description: ' Copas ' }).description).toBe(
      'Copas',
    );
    expect(
      createCategorySchema.safeParse({ ...category, description: 'a'.repeat(256) }).success,
    ).toBe(false);
  });

  it('R10: aceita o selo STANDARD, TRENDING ou nulo e recusa outro valor', () => {
    const category = { name: 'Futebol' };
    const parse = (badge: unknown) => createCategorySchema.safeParse({ ...category, badge });

    expect([parse('STANDARD').success, parse('TRENDING').success, parse(null).success]).toEqual([
      true,
      true,
      true,
    ]);
    expect(parse('GOLD').success).toBe(false);
    expect(createCategorySchema.parse(category).badge).toBeUndefined();
  });

  it('R15: recusa nome vazio e acima de 90 caracteres', () => {
    expect(createCategorySchema.safeParse({ name: '' }).success).toBe(false);
    expect(createCategorySchema.safeParse({ name: 'a'.repeat(91) }).success).toBe(false);
  });
});

describe('catalogItemIdParamSchema', () => {
  it('R8: recusa id que não é UUID', () => {
    expect(catalogItemIdParamSchema.safeParse({ id: '1' }).success).toBe(false);
  });
});

describe('listagens do catálogo', () => {
  it('R3: aplica a paginação padrão e converte o ano da query string', () => {
    expect(listAlbumsQuerySchema.parse({ year: '2026' })).toEqual({
      page: 1,
      pageSize: 20,
      year: 2026,
    });
  });

  it('R3: recusa ano inválido e filtros que não são UUID', () => {
    expect(listAlbumsQuerySchema.safeParse({ year: 'abc' }).success).toBe(false);
    expect(listCardsQuerySchema.safeParse({ albumId: 'x' }).success).toBe(false);
    expect(listCardsQuerySchema.safeParse({ rarityId: 'x' }).success).toBe(false);
  });

  it('R3: recusa a busca em branco e tira os espaços das pontas', () => {
    expect(listCategoriesQuerySchema.safeParse({ q: '   ' }).success).toBe(false);
    expect(listCategoriesQuerySchema.parse({ q: ' futebol ' }).q).toBe('futebol');
  });
});
