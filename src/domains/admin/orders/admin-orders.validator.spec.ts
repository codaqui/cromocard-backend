import { describe, expect, it } from 'vitest';

import { cancelAdminOrderSchema, listAdminOrdersQuerySchema } from './admin-orders.validator';

describe('listAdminOrdersQuerySchema (CCD111, R4, R6, R15)', () => {
  it('CA1: abre na aba Todos, nos últimos 30 dias, sem busca, com 8 por página', () => {
    expect(listAdminOrdersQuerySchema.parse({})).toEqual({
      tab: 'ALL',
      period: '30',
      q: undefined,
      page: 1,
      pageSize: 8,
    });
  });

  it('CA20 e CA22: aceita os períodos de 7, 90 e "Todos" e a aba Problema relatado', () => {
    expect(
      listAdminOrdersQuerySchema.parse({ tab: 'PROBLEM_REPORTED', period: 'all', page: '2' }),
    ).toMatchObject({ tab: 'PROBLEM_REPORTED', period: 'all', page: 2 });
    expect(listAdminOrdersQuerySchema.parse({ period: '7' }).period).toBe('7');
    expect(listAdminOrdersQuerySchema.parse({ period: '90' }).period).toBe('90');
  });

  it('R6: tira os espaços da busca, e a busca vazia vale como sem busca', () => {
    expect(listAdminOrdersQuerySchema.parse({ q: '  PED-00010 ' }).q).toBe('PED-00010');
    expect(listAdminOrdersQuerySchema.parse({ q: '   ' }).q).toBeUndefined();
  });

  it.each([
    ['aba desconhecida', { tab: 'ENVIADO' }],
    ['período fora da lista', { period: '15' }],
    ['busca com mais de 100 caracteres', { q: 'a'.repeat(101) }],
    ['página zero', { page: '0' }],
    ['página com mais de 100 pedidos', { pageSize: '101' }],
  ])('recusa %s', (_case, input) => {
    expect(listAdminOrdersQuerySchema.safeParse(input).success).toBe(false);
  });
});

describe('cancelAdminOrderSchema (CCD111, R10)', () => {
  it('CA5: aceita o motivo de 3 a 255 caracteres, sem os espaços das pontas', () => {
    expect(cancelAdminOrderSchema.parse({ reason: '  Carta danificada  ' })).toEqual({
      reason: 'Carta danificada',
    });
    expect(cancelAdminOrderSchema.safeParse({ reason: 'a'.repeat(255) }).success).toBe(true);
  });

  it.each([
    ['ausente', {}],
    ['vazio', { reason: '' }],
    ['só com espaços', { reason: '    ' }],
    ['com 2 caracteres', { reason: 'ab' }],
    ['com 256 caracteres', { reason: 'a'.repeat(256) }],
  ])('CA5: recusa o motivo %s', (_case, body) => {
    expect(cancelAdminOrderSchema.safeParse(body).success).toBe(false);
  });
});
