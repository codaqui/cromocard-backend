import { describe, expect, it } from 'vitest';

import { searchPageQuerySchema, searchQuerySchema } from './search.validator';

describe('searchQuerySchema', () => {
  it('apara o termo e aceita de 2 a 100 caracteres', () => {
    expect(searchQuerySchema.parse({ q: '  charizard ' })).toEqual({ q: 'charizard' });
    expect(searchQuerySchema.safeParse({ q: 'ab' }).success).toBe(true);
    expect(searchQuerySchema.safeParse({ q: 'a'.repeat(100) }).success).toBe(true);
  });

  it('CA9: recusa termo ausente, só com espaços, com 1 caractere ou com mais de 100', () => {
    for (const q of [undefined, '   ', ' a ', 'a'.repeat(101)]) {
      expect(searchQuerySchema.safeParse({ q }).success).toBe(false);
    }
  });
});

describe('searchPageQuerySchema', () => {
  it('L10: começa na página 1 com 8 itens', () => {
    expect(searchPageQuerySchema.parse({ q: 'char' })).toEqual({ q: 'char', page: 1, pageSize: 8 });
  });

  it('lê a paginação da URL e recusa página zero', () => {
    expect(searchPageQuerySchema.parse({ q: 'char', page: '2', pageSize: '20' })).toMatchObject({
      page: 2,
      pageSize: 20,
    });
    expect(searchPageQuerySchema.safeParse({ q: 'char', page: '0' }).success).toBe(false);
  });
});
