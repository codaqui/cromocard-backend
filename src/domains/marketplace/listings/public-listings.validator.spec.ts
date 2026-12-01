import { describe, expect, it } from 'vitest';

import { listPublicListingsQuerySchema } from './public-listings.validator';

const parse = (query: Record<string, string>) => listPublicListingsQuerySchema.safeParse(query);

describe('listPublicListingsQuerySchema', () => {
  it('CA6: sem parâmetros, ordena por mais recentes, de 8 em 8', () => {
    expect(parse({}).data).toMatchObject({ sort: '-createdAt', page: 1, pageSize: 8 });
  });

  it('CA16: aceita menor e maior preço', () => {
    expect(parse({ sort: 'price' }).success).toBe(true);
    expect(parse({ sort: '-price' }).success).toBe(true);
    expect(parse({ sort: 'name' }).success).toBe(false);
  });

  it('CA5: aceita a faixa de R$ 100 a R$ 2.000', () => {
    expect(parse({ minPrice: '100', maxPrice: '2000' }).data).toMatchObject({
      minPrice: 100,
      maxPrice: 2000,
    });
  });

  it('CA5: recusa preço mínimo maior que o máximo e preço negativo', () => {
    expect(parse({ minPrice: '2000', maxPrice: '100' }).success).toBe(false);
    expect(parse({ minPrice: '-1' }).success).toBe(false);
  });

  it('CA3, CA4: recusa categoria e condição que não são uuid', () => {
    expect(parse({ categoryId: 'pokemon' }).success).toBe(false);
    expect(parse({ conditionId: 'mint' }).success).toBe(false);
  });

  it('CA14: aceita busca de 2 a 100 caracteres, sem espaços nas pontas', () => {
    expect(parse({ q: '  chari ' }).data?.q).toBe('chari');
    expect(parse({ q: 'c' }).success).toBe(false);
    expect(parse({ q: 'c'.repeat(101) }).success).toBe(false);
  });
});
